"""Phase 3 analysis: unit rules on hand-made candles and the engine on real XAUUSD fixtures."""
import json
from pathlib import Path

import pytest

from app.analysis import engine
from app.analysis.config import resolve
from app.analysis.indicators import atr, ema, rsi
from app.analysis.liquidity import detect_sweeps, premium_discount
from app.analysis.regime import atr_percentile, classify, ema_stack
from app.analysis.structure import detect_breaks, trend_of
from app.analysis.swings import detect_swings, label_swings
from app.analysis.timeframe import analyze_timeframe
from app.analysis.zones import detect_displacement, detect_fvgs, detect_order_blocks
from app.market.models import STEP, TF, Candle, CandleSet
from app.market.quality import check, normalize

HERE = Path(__file__).parent
S = 300


def bars(rows):
    """rows of (o, h, l, c) -> M5 candles."""
    return [Candle(1_800_000_000 + i * S, o, h, l, c, 1) for i, (o, h, l, c) in enumerate(rows)]


def flat(n, p=100.0):
    return [(p, p + 1, p - 1, p)] * n


def fixture(name, tf):
    fx = json.load(open(HERE / "fixtures" / f"arom_candles_{name}.json"))
    cs = CandleSet(tf, [Candle(**{k: b[k] for k in "tohlcv"}) for b in fx["candles"]], "x", "x", 0)
    out, _ = normalize(cs, fx["candles"][-1]["t"] + STEP[tf] + 30)
    return out


# ---------- indicators ----------
def test_ema_seeded_with_sma_and_none_before():
    e = ema([1, 2, 3, 4, 5], 3)
    assert e[:2] == [None, None] and e[2] == 2 and e[3] == pytest.approx(3) and e[4] == pytest.approx(4)


def test_rsi_extremes():
    assert rsi(list(range(20)), 14)[-1] == 100.0
    assert rsi(list(range(20, 0, -1)), 14)[-1] == pytest.approx(0.0)
    assert rsi([1, 2, 3], 14) == [None, None, None]


def test_atr_wilder():
    c = bars([(10, 12, 8, 10)] * 3)
    assert atr(c, 2) == [None, 4.0, 4.0]


# ---------- swings ----------
def test_swing_needs_closed_right_side_and_confirms_late():
    rows = flat(2) + [(100, 105, 99, 100)] + flat(2)
    c = bars(rows)
    hs = [s for s in detect_swings(c, S, 2, 2) if s["type"] == "high"]
    assert len(hs) == 1 and hs[0]["price"] == 105 and hs[0]["confirmed_at"] == c[4].t + S
    # only one right-side candle closed: not a swing yet (no look-ahead / no repaint)
    assert not [s for s in detect_swings(c[:4], S, 2, 2) if s["type"] == "high"]


def test_double_top_gives_first_swing_and_labels():
    sw = [{"type": "high", "price": 10}, {"type": "low", "price": 5}, {"type": "high", "price": 12}, {"type": "low", "price": 4},
          {"type": "high", "price": 12}]
    assert [s["label"] for s in label_swings(sw)] == [None, None, "HH", "LL", "EQH"]
    c = bars(flat(2) + [(100, 105, 99, 100), (100, 105, 99, 100)] + flat(2))
    assert [s["index"] for s in detect_swings(c, S, 2, 2) if s["type"] == "high"] == [2]


# ---------- structure ----------
def _structure(rows):
    c = bars(rows)
    sw = label_swings(detect_swings(c, S, 2, 2))
    return c, sw, detect_breaks(c, S, sw, atr(c, 3), 0.05, "internal")


def test_wick_through_is_not_a_break_close_is():
    base = flat(2) + [(100, 105, 99, 100)] + flat(3)
    _, _, br = _structure(base + [(100, 108, 99, 101)])           # wick above 105, close below
    assert br == []
    _, _, br = _structure(base + [(100, 108, 99, 107)])            # close above 105
    assert [(b["kind"], b["direction"], b["level"]) for b in br] == [("BOS", "bullish", 105)]


def test_counter_break_is_choch_and_mss_with_displacement():
    rows = flat(2) + [(100, 105, 99, 100)] + flat(3) + [(104, 108, 103, 107)]  # bullish BOS of 105
    rows += [(107, 108, 104, 107), (107, 107.5, 102, 106)]                     # swing low 102 ...
    rows += [(106, 108, 104, 107)] * 2 + [(107, 107.5, 97, 98)]                # ... closed through: counter-trend
    c, sw, _ = _structure(rows)
    lows = [s for s in sw if s["type"] == "low"]
    assert lows, "fixture needs a confirmed swing low"
    br = detect_breaks(c, S, sw, atr(c, 3), 0.05, "internal")
    assert [b["kind"] for b in br][-1] == "CHOCH" and br[-1]["counter_trend"]
    br = detect_breaks(c, S, sw, atr(c, 3), 0.05, "internal", {len(c) - 1})
    assert br[-1]["kind"] == "MSS" and br[-1]["displacement"]


def test_trend_of():
    up = [{"type": "high", "label": "HH"}, {"type": "low", "label": "HL"}]
    dn = [{"type": "high", "label": "LH"}, {"type": "low", "label": "LL"}]
    assert trend_of([], up) == "BULLISH" and trend_of([], dn) == "BEARISH" and trend_of([], []) == "NEUTRAL"
    assert trend_of([{"direction": "bullish"}], dn) == "NEUTRAL"
    assert trend_of([{"direction": "bearish"}], dn) == "BEARISH"


# ---------- zones ----------
def test_fvg_status_and_invalidation():
    rows = [(100, 101, 99, 100), (100, 106, 100, 105.5), (105.5, 107, 103, 106)]   # bullish gap 101..103
    c = bars(rows)
    f = detect_fvgs(c, S, atr(c, 2), [])
    assert [(x["type"], x["lower"], x["upper"], x["status"]) for x in f] == [("bullish", 101, 103, "untouched")]
    c = bars(rows + [(106, 106, 102, 104)])
    assert detect_fvgs(c, S, atr(c, 2), [])[0]["status"] == "partially_mitigated"
    c = bars(rows + [(106, 106, 99.5, 100.5)])
    assert detect_fvgs(c, S, atr(c, 2), [])[0]["status"] == "invalidated"


def test_displacement_rules():
    cfg = resolve()["displacement"]
    c = bars(flat(15) + [(100, 106.2, 99.9, 106)])
    assert [d["direction"] for d in detect_displacement(c, S, atr(c, 14), cfg)] == ["bullish"]
    c = bars(flat(15) + [(100, 106, 99, 103)])                      # closes mid-range: not displacement
    assert detect_displacement(c, S, atr(c, 14), cfg) == []


def test_order_block_and_breaker():
    ob = resolve()["ob"]
    rows = flat(3) + [(101, 101.5, 99, 99.5), (99.5, 110, 99.4, 109.8)] + flat(2, 109.8)
    c = bars(rows)
    disp = [{"index": 4, "direction": "bullish", "time": c[4].t}]
    br = [{"break_index": 4, "direction": "bullish", "kind": "BOS", "scope": "internal", "level": 105, "break_time": c[4].t,
           "confirmed_at": c[4].t + S}]
    obs, brk = detect_order_blocks(c, S, disp, br, ob)
    assert [(o["direction"], o["candle_time"], o["status"]) for o in obs] == [("bullish", c[3].t, "untouched")] and brk == []
    c2 = bars(rows + [(109.8, 109.8, 97, 98)])                        # closes below the OB bottom -> bearish breaker
    obs, brk = detect_order_blocks(c2, S, disp, br, ob)
    assert obs[0]["status"] == "invalidated"
    assert [(b["direction"], b["created_at"]) for b in brk] == [("bearish", c2[-1].t + S)]


# ---------- liquidity ----------
def test_sweep_confirmed_failed_pending():
    lv = [{"name": "PDH", "side": "BSL", "price": 105, "created_at": 0}]
    c = bars(flat(2) + [(100, 106, 99, 104)])
    assert detect_sweeps(c, S, lv, 3)[0]["status"] == "confirmed"
    c = bars(flat(2) + [(100, 106, 99, 105.5)] + [(105.5, 106, 105.2, 105.6)] * 3)
    assert detect_sweeps(c, S, lv, 3)[0]["status"] == "failed"
    c = bars(flat(2) + [(100, 106, 99, 105.5)])
    assert detect_sweeps(c, S, lv, 3)[0]["status"] == "pending"


def test_premium_discount():
    c = bars([(100, 101, 99, 108)])
    pd = premium_discount(c, [{"type": "high", "price": 110, "time": 0, "confirmed_at": 0},
                              {"type": "low", "price": 100, "time": 0, "confirmed_at": 0}])
    assert pd["zone"] == "premium" and pd["equilibrium"] == 105 and pd["position_pct"] == 80
    assert premium_discount(c, [])["available"] is False


# ---------- regime ----------
def test_regime():
    cfg = resolve()["regime"]
    assert ema_stack(5, 4, 3, 2) == "BULLISH" and ema_stack(1, 2, 3, 4) == "BEARISH" and ema_stack(1, None, 1, 1) == "INSUFFICIENT"
    assert classify("BULLISH", "BULLISH", 90, cfg) == {"regime": "TRENDING_UP", "volatility": "HIGH", "atr_percentile": 90, "ema_stack": "BULLISH"}
    assert classify("NEUTRAL", "MIXED", None, cfg)["regime"] == "RANGING"
    assert classify("BULLISH", "BEARISH", 50, cfg)["regime"] == "TRANSITION"
    assert atr_percentile([1.0] * 5, 100) is None


# ---------- no look-ahead on real data ----------
def test_no_repaint_on_real_h1():
    c, cfg = fixture("h1", TF.H1), resolve()
    full = analyze_timeframe("H1", c, STEP[TF.H1], cfg)
    part = analyze_timeframe("H1", c[:1800], STEP[TF.H1], cfg)
    cut = c[1799].t + STEP[TF.H1]
    key = lambda s: (s["type"], s["price"], s["time"], s["confirmed_at"])
    for scope in ("internal", "external"):
        assert [key(s) for s in part["swings"][scope]] == [key(s) for s in full["swings"][scope] if s["confirmed_at"] <= cut]
        bk = lambda b: (b["kind"], b["direction"], b["level"], b["break_time"])
        assert [bk(b) for b in part["breaks"][scope]] == [bk(b) for b in full["breaks"][scope] if b["confirmed_at"] <= cut]
    fk = lambda f: (f["type"], f["upper"], f["lower"], f["created_at"])
    assert [fk(f) for f in part["fair_value_gaps"]] == [fk(f) for f in full["fair_value_gaps"] if f["created_at"] <= cut]
    for i in range(len(part["series"]["ema200"])):
        assert part["series"]["ema200"][i] == full["series"]["ema200"][i]


# ---------- engine ----------
def test_engine_on_real_fixtures():
    sets = {}
    for tf, name in ((TF.H1, "h1"), (TF.M5, "m5")):
        fx = json.load(open(HERE / "fixtures" / f"arom_candles_{name}.json"))
        sets[tf] = CandleSet(tf, [Candle(**{k: b[k] for k in "tohlcv"}) for b in fx["candles"]], "x", "x", 0)
    now = sets[TF.M5].candles[-1].t + STEP[TF.M5] + 30
    sets = {tf: check(cs, now) for tf, cs in sets.items()}
    r = engine.analyze(sets, now)
    assert r["stage"] == "PHASE_3_ANALYSIS_ONLY" and "Not financial advice" in r["disclaimer"]
    assert r["timeframes"]["D1"]["status"] == "MISSING" and r["timeframes"]["H4"]["status"] == "MISSING"
    assert r["timeframes"]["H1"]["status"] == "OK" and r["timeframes"]["M5"]["status"] == "OK"
    assert r["data_status"] in ("DEGRADED", "MARKET_CLOSED", "STALE")
    assert set(r["mtf"]["by_timeframe"]) == {"H1", "M5"}
    s = engine.summary(r["timeframes"]["H1"])
    assert "series" not in s and "index" not in json.dumps(s)
    d = engine.detail(r["timeframes"]["M5"], sets[TF.M5].candles)
    assert len(d["breaks"]) <= 20 and len(d["fair_value_gaps"]) <= 20
    assert d["chart"]["candles"] and len(d["chart"]["ema20"]) == len(d["chart"]["candles"])
    blob = json.dumps(d).upper()
    for word in ("BUY", "SELL", "ENTRY", "TAKE_PROFIT", "STOP_LOSS"):
        assert f'"{word}' not in blob


def test_alignment():
    assert engine.alignment({"H1": "BULLISH", "M5": "BULLISH"}) == "ALIGNED"
    assert engine.alignment({"H1": "BULLISH", "M5": "NEUTRAL"}) == "PARTIAL"
    assert engine.alignment({"H1": "BULLISH", "M5": "BEARISH"}) == "CONFLICTING"
    assert engine.alignment({}) == "NEUTRAL"
