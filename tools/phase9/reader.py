"""Runs under the terminal's Wine prefix. Outputs only anonymous gold market data."""
import json
import time
import MetaTrader5 as mt

SYMBOL = "XAUUSDm"
SERVER = "Exness-MT5Trial17"


def connected():
    acc = mt.account_info()
    terminal = mt.terminal_info()
    return (terminal and terminal.connected and acc and acc.server == SERVER
            and acc.trade_mode == mt.ACCOUNT_TRADE_MODE_DEMO)


def bars(tf, count):
    rows = mt.copy_rates_from_pos(SYMBOL, tf, 0, count)
    if rows is None:
        return []
    return [[int(r["time"]), *[float(r[k]) for k in ("open", "high", "low", "close")]] for r in rows]


def stream():
    if not mt.initialize(r"C:\Program Files\MetaTrader 5\terminal64.exe", timeout=12000):
        return
    last = 0
    try:
        while connected():
            start = time.monotonic()
            q = mt.symbol_info_tick(SYMBOL)
            if q and abs(time.time() - q.time) < 10 and q.time_msc > last:
                rows = mt.copy_ticks_range(SYMBOL, q.time - 75, q.time + 1, mt.COPY_TICKS_ALL)
                if rows is not None and len(rows):
                    ticks = [[int(r["time_msc"]), float(r["bid"]), float(r["ask"])] for r in rows]
                    stamp = ticks[-1][0]
                    data = dict(server=SERVER, symbol=SYMBOL, demo=True, ticks=ticks)
                    if stamp % 300000 < 65000:
                        data.update(m5=bars(mt.TIMEFRAME_M5, 28), m15=bars(mt.TIMEFRAME_M15, 400))
                    if not connected():
                        return
                    print(json.dumps(data, separators=(",", ":"), allow_nan=False), flush=True)
                    last = stamp
            time.sleep(max(1, 15 - (time.monotonic() - start)))
    finally:
        mt.shutdown()


if __name__ == "__main__":
    stream()
