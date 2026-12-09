"""Primary: the AROM TRADE candles endpoint (aromx.trade/api/candles), the same feed the Telegram signal bot uses.
Inside it: Binance XAUT/USDT shifted to spot → Twelve Data spot → Yahoo futures; the response names the source.
One response uses one shift, so the series is internally consistent. Deep history: M1 2000, M5 1000, M15 1500, H1 2400."""
import time

import httpx

from ..models import TF, Candle, CandleSet
from .base import ProviderError

_TF = {TF.M1: "1", TF.M5: "5", TF.M15: "15", TF.H1: "60"}


class AromCandlesProvider:
    name = "arom_candles_api"

    def __init__(self, base_url: str, client: httpx.Client | None = None, timeout_s: float = 8.0):
        self.base = base_url.rstrip("/")
        self.client = client or httpx.Client(timeout=timeout_s, headers={"User-Agent": "aurum-engine/0.2"})

    def supports(self, tf: TF) -> bool:
        return tf in _TF

    def fetch(self, tf: TF, limit: int, now: int) -> CandleSet:
        if tf not in _TF:
            raise ProviderError(f"{self.name}: {tf.value} not offered")
        try:
            r = self.client.get(f"{self.base}/api/candles", params={"symbol": "XAUUSD", "tf": _TF[tf]})
        except httpx.HTTPError as e:
            raise ProviderError(f"{self.name}: {type(e).__name__}") from None
        if r.status_code != 200:
            raise ProviderError(f"{self.name}: HTTP {r.status_code}")
        try:
            j = r.json()
            src = str(j["source"])
            rows = j["candles"][-limit:]
            candles = [Candle(int(x["t"]), float(x["o"]), float(x["h"]), float(x["l"]), float(x["c"]), float(x.get("v") or 0)) for x in rows]
        except (KeyError, TypeError, ValueError) as e:
            raise ProviderError(f"{self.name}: bad payload ({type(e).__name__})") from None
        if j.get("symbol") not in (None, "XAUUSD"):
            raise ProviderError(f"{self.name}: wrong symbol")
        derived = "shifted" in src.lower() or "futures" in src.lower()
        return CandleSet(tf, candles, src, self.name, int(j.get("fetchedAt") or now or time.time()), derived=derived)
