"""The Python analysis must agree with the AROM GLEM JavaScript engine (api/_lib/glem) on real candles.
Runs node on the same normalized fixture; skipped when node or the GLEM sources are not present."""
import json
import shutil
import subprocess
from pathlib import Path

import pytest

from app.analysis.config import resolve
from app.analysis.indicators import atr
from app.analysis.liquidity import detect_sweeps, equal_levels, premium_discount, reference_levels, swing_liquidity
from app.analysis.structure import detect_breaks, trend_of
from app.analysis.swings import detect_swings, label_swings
from app.analysis.zones import detect_displacement, detect_fvgs, detect_order_blocks
from app.market.models import STEP, TF, Candle, CandleSet
from app.market.quality import normalize

HERE = Path(__file__).parent
GLEM = HERE.parents[2] / "api" / "_lib" / "glem"
pytestmark = pytest.mark.skipif(not shutil.which("node") or not GLEM.exists(), reason="node or GLEM sources not available")


def load(name, tf):
    fx = json.load(open(HERE / "fixtures" / f"arom_candles_{name}.json"))
    cs = CandleSet(tf, [Candle(**{k: b[k] for k in "tohlcv"}) for b in fx["candles"]], "x", "x", 0)
    return normalize(cs, fx["candles"][-1]["t"] + STEP[tf] + 30)[0]


@pytest.mark.parametrize("name,tf", [("h1", TF.H1), ("m5", TF.M5)])
def test_matches_glem(name, tf, tmp_path):
    c, step, cfg = load(name, tf), STEP[tf], resolve()
    src = tmp_path / "in.json"
    src.write_text(json.dumps({"step": step, "candles": [[b.t, b.o, b.h, b.l, b.c, b.v] for b in c]}))
    g = json.loads(subprocess.run(["node", str(HERE / "glem_reference.js"), str(src)], capture_output=True, text=True, check=True).stdout)
    A = atr(c, 14)
    iS, eS = label_swings(detect_swings(c, step, 2, 2)), label_swings(detect_swings(c, step, 5, 5))
    disp = detect_displacement(c, step, A, cfg["displacement"])
    di = {x["index"] for x in disp}
    iB, eB = detect_breaks(c, step, iS, A, 0.05, "internal", di), detect_breaks(c, step, eS, A, 0.05, "external", di)
    fvg = detect_fvgs(c, step, A, disp, 0.0)
    ob, _ = detect_order_blocks(c, step, disp, sorted(iB + eB, key=lambda b: b["break_index"]), cfg["ob"])
    eq, sl = equal_levels(c, iS, A, cfg), swing_liquidity(c, iS, eS, all_levels=True)
    R = lambda v: None if v is None else round(v, 6)
    assert [R(x) for x in A] == [R(x) for x in g["atr"]]
    for py, js in ((iS, g["iS"]), (eS, g["eS"])):
        assert [(s["type"], s["price"], s["time"], s["confirmed_at"], s["label"]) for s in py] == \
               [(s["type"], s["price"], s["time"], s["confirmedAt"], s["label"]) for s in js]
    kind = lambda k: "MSS" if k in ("MSS", "CHOCH") else k     # GLEM names every counter-trend break MSS
    for py, js in ((iB, g["iB"]), (eB, g["eB"])):
        assert [(kind(b["kind"]), b["direction"], b["level"], b["break_time"]) for b in py] == \
               [(b["kind"], b["direction"], b["level"], b["break_time"]) for b in js]
    assert [(x["time"], x["direction"]) for x in disp] == [(x["time"], x["direction"]) for x in g["disp"]]
    F = ("type", "upper", "lower", "created_at", "status", "filled_pct", "displacement")
    assert [tuple(f[k] for k in F) for f in fvg] == [tuple(f[k] for k in F) for f in g["fvg"]]
    O = ("direction", "top", "bottom", "candle_time", "created_at", "status")
    assert [tuple(o[k] for k in O) for o in ob] == [tuple(o[k] for k in O) for o in g["ob"]]
    for side in ("highs", "lows"):
        assert [(e["price"], e["created_at"], e["status"]) for e in eq[side]] == [(e["price"], e["createdAt"], e["status"]) for e in g["eq"][side]]
    assert [(l["name"], l["price"], l["status"], l["touched_at"]) for l in sl] == [(l["name"], l["price"], l["status"], l["touched_at"]) for l in g["sl"]]
    refs = reference_levels(c, step, cfg)
    assert [(l["name"], l["price"], l["from"], l["to"], l["status"]) for l in refs] == \
           [(l["name"], l["price"], l["from"], l["to"], l["status"]) for l in g["refs"]]
    sw = detect_sweeps(c, step, sl, 3)
    assert [(s["level"]["price"], s["sweep_time"], s["status"], s["sweep_extreme"]) for s in sw] == \
           [(s["liquidity_level"]["price"], s["sweep_time"], s["status"], s["sweep_extreme"]) for s in g["sw"]]
    pd = premium_discount(c, eS)
    assert (pd["zone"], pd["equilibrium"], pd["position_pct"]) == (g["pd"]["current_zone"], g["pd"]["equilibrium"], g["pd"]["position_pct"])
    assert (trend_of(eB, eS), trend_of(iB, iS)) == (g["trend"]["e"], g["trend"]["i"])
