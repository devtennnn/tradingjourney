"""Secondary: candles already stored in public.market_candles by the minute collector (intel-data).
The collector re-stores recent candles with each new spot shift, so for every open time the newest copy is used."""
from sqlalchemy import text
from sqlalchemy.engine import Engine

from ..models import STEP, TF, Candle, CandleSet
from .base import ProviderError

_SQL = text("""
  select distinct on (t) extract(epoch from t)::bigint as t, o, h, l, c, coalesce(v, 0) as v, source,
         extract(epoch from fetched_at)::bigint as fa
  from public.market_candles
  where symbol = 'XAUUSD' and tf = :tf and t >= to_timestamp(:since)
  order by t desc, fetched_at desc
  limit :n""")


class StoreProvider:
    name = "supabase_store"

    def __init__(self, engine_factory):
        self.engine_factory = engine_factory

    def supports(self, tf: TF) -> bool:
        return tf in (TF.M1, TF.M5, TF.M15, TF.H1, TF.H4)

    def fetch(self, tf: TF, limit: int, now: int) -> CandleSet:
        eng: Engine | None = self.engine_factory()
        if eng is None:
            raise ProviderError(f"{self.name}: database not configured")
        try:
            with eng.connect() as c:
                rows = c.execute(_SQL, {"tf": STEP[tf], "since": now - STEP[tf] * (limit + 50) * 3, "n": limit}).mappings().all()
        except Exception as e:
            raise ProviderError(f"{self.name}: {type(e).__name__}") from None
        rows = list(reversed(rows))
        if not rows:
            raise ProviderError(f"{self.name}: no rows")
        sources = {r["source"] for r in rows}
        candles = [Candle(int(r["t"]), float(r["o"]), float(r["h"]), float(r["l"]), float(r["c"]), float(r["v"])) for r in rows]
        src = rows[-1]["source"] + (f" (+{len(sources) - 1} earlier shifts)" if len(sources) > 1 else "")
        cs = CandleSet(tf, candles, src, self.name, max(int(r["fa"]) for r in rows),
                       derived=any("shifted" in s.lower() for s in sources))
        return cs


_TICK = text("""select extract(epoch from t)::bigint as t, bid, ask, spread, source from public.market_ticks
               where symbol = 'XAUUSD' order by t desc limit 1""")


def latest_tick(engine_factory) -> dict | None:
    """Newest broker bid / ask, if a broker quote feed is running (none is in Dec 2026)."""
    eng = engine_factory()
    if eng is None:
        return None
    try:
        with eng.connect() as c:
            r = c.execute(_TICK).mappings().first()
    except Exception:
        return None
    return dict(r) if r else None
