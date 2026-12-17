"""macOS LaunchAgent. No MT5 login, broker secrets, trading or WebRequest permissions."""
import json
import os
from pathlib import Path
import subprocess as sp
import time
import urllib.request
import urllib.error
import selectors

BASE = Path(__file__).resolve().parent
PREFIX = Path.home() / "Library/Application Support/net.metaquotes.wine.metatrader5"
WINE = "/Applications/MetaTrader 5.app/Contents/SharedSupport/wine/bin/wine"
URL = "https://sksvwikfyrdhgjngekqp.supabase.co/functions/v1/phase9-shadow"


def status(message):
    (BASE / "last-status").write_text(time.strftime("%Y-%m-%d %H:%M:%S UTC ", time.gmtime()) + message + "\n")


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def main():
    os.umask(0o077)
    if sp.call(["/usr/bin/pgrep", "-if", "terminal64[.]exe"], stdout=sp.DEVNULL):
        status("waiting for terminal")
        return
    opener = urllib.request.build_opener(NoRedirect())
    env = dict(os.environ, WINEPREFIX=str(PREFIX), WINEDEBUG="-all", PYTHONHASHSEED="17")
    proc = sp.Popen([WINE, str(BASE / "win/python.exe"), str(BASE / "reader.py")],
                    stdout=sp.PIPE, stderr=sp.DEVNULL, env=env, cwd=BASE)
    try:
        with selectors.DefaultSelector() as poll:
            poll.register(proc.stdout, selectors.EVENT_READ)
            while poll.select(75):
                line = proc.stdout.readline(600001)
                if not line:
                    status("reader stopped or wrong account")
                    return
                if len(line) > 600000 or not line.startswith(b"{"):
                    status("invalid batch")
                    return
                key = (BASE / "feed.key").read_text().strip()
                req = urllib.request.Request(URL, line, {"Content-Type": "application/json", "x-feed-key": key})
                try:
                    with opener.open(req, timeout=12) as response:
                        ack = json.load(response)
                        status("accepted %d bar %d" % (ack["accepted"], ack["bar"]))
                except urllib.error.HTTPError as exc:
                    status("HTTP %d" % exc.code)
                except (ValueError, OSError):
                    status("network or response error")
            status("no fresh ticks")
    finally:
        if proc.poll() is None:
            proc.terminate()
            try:
                proc.wait(timeout=5)
            except sp.TimeoutExpired:
                proc.kill()


if __name__ == "__main__":
    main()
