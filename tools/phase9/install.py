"""Install after provisioning the local reader runtime and a paired feed.key."""
from pathlib import Path
import os
import plistlib
import subprocess as sp
import shutil

os.umask(0o077)
base = Path.home() / "Library/Application Support/TradingJourney/Phase9"
assert (base / "win/python.exe").is_file()
assert len((base / "feed.key").read_text().strip()) == 64
label = "trade.arom.phase9"
plist = Path.home() / "Library/LaunchAgents" / (label + ".plist")
plist.parent.mkdir(exist_ok=True)
domain = "gui/%d" % os.getuid()
settings = dict(Label=label, ProgramArguments=["/usr/bin/python3", str(base / "bridge.py")],
                StartInterval=60, RunAtLoad=True, WorkingDirectory=str(base))
if plist.exists():
    assert plistlib.loads(plist.read_bytes()) == settings
    sp.run(["launchctl", "bootout", domain, str(plist)], check=False)
for file in ("reader.py", "bridge.py"):
    shutil.copyfile(Path(__file__).with_name(file), base / file)
plist.write_bytes(plistlib.dumps(settings))
sp.run(["plutil", "-lint", str(plist)], check=True)
sp.run(["launchctl", "bootstrap", domain, str(plist)], check=True)
