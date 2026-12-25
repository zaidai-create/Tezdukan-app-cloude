"""Is the installed system (deploy/install.sh) all right? Run on a throwaway computer only: it stops programs hard.

    sudo WI_CODE=… /opt/warehouse-intelligence/parts/bin/python tests/installed.py [again]

First time: names the owner with the setup code, plays a film as a phone would, pulls the plug on all three
programs and looks whether they come back, makes a copy of the records. With `again` (after an update): are
the owner, the camera and the movement still there?"""

from __future__ import annotations

import subprocess
import sys
import time
from pathlib import Path

from visitor import FILM, Visitor, visit

WEB = "http://127.0.0.1:8080"
UNITS = ("warehouse-web", "warehouse-watch", "warehouse-work")


def run(*words: str) -> str:
    done = subprocess.run(words, capture_output=True, text=True, check=False)
    return (done.stdout + done.stderr).strip()


def until(what: str, check, patience: float = 60) -> None:
    end = time.time() + patience
    while time.time() < end:
        try:
            if check():
                print(f"ok    {what}", flush=True)
                return
        except Exception:
            pass
        time.sleep(1)
    for u in UNITS:
        print(run("journalctl", "-u", u, "-n", "30", "--no-pager"))
    raise SystemExit(f"FAILED {what}")


def running() -> bool:
    return all(run("systemctl", "is-active", u) == "active" for u in UNITS)


def main() -> None:
    until("the three programs run", running)
    until("the screens answer", lambda: Visitor(WEB).ask("GET", "/api/door"))
    if "again" in sys.argv:
        v = Visitor(WEB)
        assert v.ask("GET", "/api/door")["ready"], "the warehouse is gone"
        v.come_in()
        assert v.movements() and v.ask("GET", "/api/cameras"), "records are gone"
        print("ok    after the update everything is still there")
        return
    got = visit(WEB, FILM)
    print(f"ok    a carton was seen: {got['movement']['text']} ({got['after']:.0f} s after the start)")
    outside = Visitor("https://127.0.0.1:8443")
    assert outside.ask("GET", "/api/door")["ready"]
    print("ok    the door for phones answers")
    users = {run("ps", "-o", "user=", "-p", run("systemctl", "show", "-p", "MainPID", "--value", u)) for u in UNITS}
    assert users <= {"warehouse", "warehou+"}, users
    print("ok    the programs run without rights over the computer")
    for u in UNITS:
        run("systemctl", "kill", "-s", "KILL", u)
    time.sleep(1)
    until("they come back by themselves after being killed", running)
    until("… and answer", lambda: Visitor(WEB).ask("GET", "/api/door")["ready"])
    said = run("systemctl", "start", "warehouse-backup")
    copies = list(Path("/var/lib/warehouse-intelligence/backups").glob("records-*.dump"))
    assert copies, said + run("journalctl", "-u", "warehouse-backup", "-n", "30", "--no-pager")
    print("ok    the nightly copy works")
    assert run("systemctl", "is-active", "warehouse-backup.timer") == "active"
    for secret in ("/etc/warehouse-intelligence.admin", "/etc/warehouse-intelligence/wi.env"):
        assert Path(secret).stat().st_mode & 0o077 == 0, f"others can read {secret}"
    said = run("wi", "doctor")
    print(said)
    assert "FIX" not in said


if __name__ == "__main__":
    main()
