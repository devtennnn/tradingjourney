"""Market data types. Times are UTC epoch seconds of the candle OPEN; a candle is closed once t + step <= now."""
from dataclasses import dataclass, field
from enum import Enum

INSTRUMENT = "XAUUSD"


class TF(str, Enum):
    M1 = "M1"
    M5 = "M5"
    M15 = "M15"
    H1 = "H1"
    H4 = "H4"
    D1 = "D1"


STEP: dict[TF, int] = {TF.M1: 60, TF.M5: 300, TF.M15: 900, TF.H1: 3600, TF.H4: 14400, TF.D1: 86400}
ANALYSIS_TFS = (TF.M5, TF.M15, TF.H1, TF.H4, TF.D1)


class Quality(str, Enum):
    VERIFIED = "VERIFIED"          # fresh, complete, every check passed
    DEGRADED = "DEGRADED"          # usable for display, a check warned (gap, spike, derived source...): no new trades
    STALE = "STALE"                # newest closed candle is too old while the market is open
    UNAVAILABLE = "UNAVAILABLE"    # nothing usable


class Freshness(str, Enum):
    REALTIME = "REALTIME"          # newest closed candle is the one that just closed
    DELAYED = "DELAYED"            # older than that but within the stale limit
    HISTORICAL = "HISTORICAL"      # market closed: the last candles are historical by definition


@dataclass(frozen=True)
class Candle:
    t: int
    o: float
    h: float
    l: float
    c: float
    v: float = 0.0


@dataclass
class QualityReport:
    status: Quality
    freshness: Freshness | None
    issues: list[str] = field(default_factory=list)       # machine codes, e.g. "gap:3", "stale:1260s"
    last_t: int | None = None                             # open time of the newest closed candle
    lag_s: int | None = None                              # seconds since that candle closed


@dataclass
class CandleSet:
    tf: TF
    candles: list[Candle]
    source: str                                          # exactly what the provider says it is
    provider: str                                        # our adapter name
    fetched_at: int
    derived: bool = False                                # True when the price is not a direct spot / broker quote
    built_from: TF | None = None                         # set when aggregated (e.g. H4 from H1)
    report: QualityReport | None = None
