"""Market data service: asks providers in order, checks every answer, never mixes sources inside one series and
never fills a hole with made-up candles. When nothing usable comes back the answer is UNAVAILABLE."""
import threading
import time
from dataclasses import asdict

from .aggregate import aggregate
from .models import ANALYSIS_TFS, INSTRUMENT, STEP, TF, CandleSet, Quality, QualityReport
from .providers.base import CandleProvider, ProviderError
from .quality import check
from .sessions import market_open, sessions_at

_RANK = {Quality.VERIFIED: 3, Quality.DEGRADED: 2, Quality.STALE: 1, Quality.UNAVAILABLE: 0}
DEFAULT_LIMIT = {TF.M1: 300, TF.M5: 1000, TF.M15: 1500, TF.H1: 2400}
MAX_TICK_AGE_S = 30


class MarketDataService:
    def __init__(self, providers: list[CandleProvider], tick_reader=None, cache_s: int = 20, clock=time.time):
        self.providers, self.tick_reader, self.cache_s, self.clock = providers, tick_reader, cache_s, clock
        self._cache: dict[TF, tuple[float, CandleSet, list[str]]] = {}
        self._lock = threading.Lock()

    # ------------------------------------------------------------------ candles
    def _direct(self, tf: TF, now: int) -> tuple[CandleSet, list[str]]:
        best, errors = None, []
        for p in self.providers:
            if not p.supports(tf):
                continue
            try:
                cs = check(p.fetch(tf, DEFAULT_LIMIT.get(tf, 1000), now), now)
            except ProviderError as e:
                errors.append(str(e))
                continue
            if best is None or _RANK[cs.report.status] > _RANK[best.report.status]:
                best = cs
            if cs.report.status == Quality.VERIFIED:
                break
            errors.append(f"{p.name}: {cs.report.status.value}")
        if best is None:
            best = CandleSet(tf, [], "none", "none", now, report=QualityReport(Quality.UNAVAILABLE, None, ["no_provider_answered"]))
        return best, errors

    def candles(self, tf: TF) -> tuple[CandleSet, list[str]]:
        now = int(self.clock())
        with self._lock:
            hit = self._cache.get(tf)
            if hit and now - hit[0] < self.cache_s:
                return hit[1], hit[2]
        if tf in (TF.H4, TF.D1):
            h1, errors = self.candles(TF.H1)
            if not h1.candles:
                cs = CandleSet(tf, [], h1.source, h1.provider, now, report=QualityReport(Quality.UNAVAILABLE, None, ["no_h1_to_build_from"]))
            else:
                cs = check(aggregate(h1, tf, now), now)
                if h1.report and h1.report.status == Quality.STALE and cs.report.status == Quality.VERIFIED:
                    cs.report.status = Quality.STALE
                    cs.report.issues.append("built_from_stale_h1")
        else:
            cs, errors = self._direct(tf, now)
        with self._lock:
            self._cache[tf] = (now, cs, errors)
        return cs, errors

    # ------------------------------------------------------------------ snapshot
    def snapshot(self) -> dict:
        now = int(self.clock())
        frames, worst = {}, Quality.VERIFIED
        for tf in ANALYSIS_TFS:
            cs, errors = self.candles(tf)
            r = cs.report
            frames[tf.value] = {
                "status": r.status.value, "freshness": r.freshness.value if r.freshness else None,
                "last_candle_open": r.last_t, "last_candle_close": (r.last_t + STEP[tf]) if r.last_t else None, "lag_s": r.lag_s,
                "candles": len(cs.candles), "source": cs.source, "provider": cs.provider, "derived": cs.derived,
                "built_from": cs.built_from.value if cs.built_from else None, "issues": r.issues, "provider_errors": errors,
            }
            if _RANK[r.status] < _RANK[worst]:
                worst = r.status
        price = None
        for tf in (TF.M1, TF.M5):
            cs, _ = self.candles(tf)
            if cs.candles and cs.report.status in (Quality.VERIFIED, Quality.DEGRADED):
                last = cs.candles[-1]
                price = {"value": round(last.c, 2), "kind": "last_closed_candle", "timeframe": tf.value, "at": last.t + STEP[tf],
                         "source": cs.source, "derived": cs.derived, "status": cs.report.status.value,
                         "freshness": cs.report.freshness.value if cs.report.freshness else None}
                break
        tick = self.tick_reader() if self.tick_reader else None
        quote = None
        if tick and tick.get("bid") and tick.get("ask") and now - int(tick["t"]) <= MAX_TICK_AGE_S:
            quote = {"bid": float(tick["bid"]), "ask": float(tick["ask"]), "spread": round(float(tick["ask"]) - float(tick["bid"]), 2),
                     "at": int(tick["t"]), "source": tick.get("source")}
        is_open = market_open(now)
        return {
            "instrument": INSTRUMENT, "as_of": now, "market_open": is_open, "sessions": sessions_at(now),
            "price": price, "quote": quote,
            "spread_status": "OK" if quote else "UNAVAILABLE",          # no broker bid / ask feed is connected yet
            "data_quality": worst.value if price else Quality.UNAVAILABLE.value,
            "analysis_ready": worst == Quality.VERIFIED and price is not None and is_open,
            "timeframes": frames,
        }


def report_dict(r: QualityReport) -> dict:
    d = asdict(r)
    d["status"] = r.status.value
    d["freshness"] = r.freshness.value if r.freshness else None
    return d
