import json
import os

import httpx
import pytest

from app.market.aggregate import aggregate
from app.market.models import TF, Quality
from app.market.providers.arom_api import AromCandlesProvider
from app.market.providers.base import ProviderError
from app.market.quality import check

FIX = json.load(open(os.path.join(os.path.dirname(__file__), "fixtures", "arom_candles_h1.json")))   # real response, 9 Dec 2026
NOW = FIX["fetchedAt"]


def prov(handler):
    return AromCandlesProvider("https://aromx.test", client=httpx.Client(transport=httpx.MockTransport(handler)))


def test_real_h1_payload_verified():
    seen = {}

    def h(req):
        seen.update(req.url.params)
        return httpx.Response(200, json=FIX)
    cs = check(prov(h).fetch(TF.H1, 2400, NOW), NOW)
    assert seen == {"symbol": "XAUUSD", "tf": "60"}
    assert cs.derived and "shifted" in cs.source
    assert cs.report.status == Quality.VERIFIED, cs.report.issues
    assert len(cs.candles) > 2000


@pytest.mark.parametrize("resp", [httpx.Response(502, json={"error": "no market data"}), httpx.Response(200, json={"x": 1}),
                                  httpx.Response(200, text="not json")])
def test_bad_responses_raise(resp):
    with pytest.raises(ProviderError):
        prov(lambda r: resp).fetch(TF.M15, 100, NOW)


def test_network_error_and_unsupported_tf():
    def boom(req):
        raise httpx.ConnectTimeout("t")
    with pytest.raises(ProviderError):
        prov(boom).fetch(TF.M5, 100, NOW)
    with pytest.raises(ProviderError):
        prov(lambda r: httpx.Response(200, json=FIX)).fetch(TF.D1, 100, NOW)


def test_h4_and_d1_built_from_real_h1():
    h1 = check(prov(lambda r: httpx.Response(200, json=FIX)).fetch(TF.H1, 2400, NOW), NOW)
    h4 = check(aggregate(h1, TF.H4, NOW), NOW)
    d1 = check(aggregate(h1, TF.D1, NOW), NOW)
    assert h4.report.status == Quality.VERIFIED, h4.report.issues
    assert all(c.t % 14400 == 0 for c in h4.candles)
    b = h4.candles[-1]
    members = [c for c in h1.candles if b.t <= c.t < b.t + 14400]
    assert (b.o, b.h, b.l, b.c) == (members[0].o, max(c.h for c in members), min(c.l for c in members), members[-1].c)
    assert 90 <= len(d1.candles) <= 130                    # ~5 trading days a week over ~20 weeks
    assert d1.candles[-1].t + 86400 <= NOW + 86400
    assert d1.built_from == TF.H1
