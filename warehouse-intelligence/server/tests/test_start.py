"""`wi start`: one window on an ordinary computer runs everything, and nothing is lost or left over."""

from __future__ import annotations

import datetime as dt
import hashlib
import http.server
import os
import re
import shutil
import socket
import ssl
import sys
import threading
import time
from pathlib import Path

import httpx
import psutil
import psycopg
import pytest
from visitor import FILM, Visitor, visit

from wi import cli, doctor
from wi import start as program
from wi.config import Settings
from wi.db.server import Server, folders
from wi.vision.detector import Detection

MODEL = Path(cli.__file__).parent / "models" / "embed" / "model.onnx"

# --- the database that comes along --------------------------------------------------------------------------


@pytest.fixture
def server(tmp_path):
    if not folders():
        pytest.skip("no PostgreSQL programs here")
    s = Server(tmp_path / "database")
    yield s
    s.stop()
    shutil.rmtree(s.home, ignore_errors=True)


def test_only_this_computer_and_only_with_the_password(server):
    server.start()
    with psycopg.connect(server.address()) as db:
        assert db.execute("select current_setting('listen_addresses')").fetchone()[0] == "127.0.0.1"
        assert db.execute("select current_setting('fsync')").fetchone()[0] == "on", "a power cut must not cost a record"
    with pytest.raises(psycopg.OperationalError):
        psycopg.connect(server.address(password="something else"), connect_timeout=5)
    if sys.platform != "win32":
        assert (server.home / "password").stat().st_mode & 0o077 == 0


def test_it_comes_up_again_after_a_window_was_killed_and_after_a_power_cut(server):
    server.start()
    with psycopg.connect(server.address(), autocommit=True) as db:
        db.execute("create table kept as select 7 as n")
    again = Server(server.home)
    again.home, again.data, again.user = server.home, server.data, server.user  # the same folder, a new window
    again.start()
    with psycopg.connect(again.address()) as db:
        assert db.execute("select n from kept").fetchone()[0] == 7
    again.stop()
    # After a power cut the note of the old server is still there, and its number belongs to somebody else.
    (again.data / "postmaster.pid").write_text(f"{psutil.Process().pid}\n{again.data}\n1\n5432\n\n127.0.0.1\n")
    again.start()
    with psycopg.connect(again.address()) as db:
        assert db.execute("select n from kept").fetchone()[0] == 7


@pytest.mark.skipif(not hasattr(os, "geteuid") or os.geteuid() != 0, reason="only root starts it as another user")
def test_root_may_keep_the_programs_in_a_closed_folder(tmp_path, monkeypatch):
    programs, closed = folders()[0], tmp_path / "closed"
    package = programs.parents[1]
    for part in (package, package.with_name(f"{package.name}.libs")):
        if part.exists():
            shutil.copytree(part, closed / part.name, symlinks=True)
    closed.chmod(0o700)
    monkeypatch.setattr("wi.db.server.folders", lambda: [closed / programs.relative_to(package.parent)])
    s = Server(tmp_path / "database")
    s.stop()  # nothing runs yet: nothing happens
    try:
        with s, psycopg.connect(s.address()) as db:
            assert db.execute("select 1").fetchone() == (1,)
    finally:
        shutil.rmtree(s.home, ignore_errors=True)


def test_an_empty_setting_is_no_setting(tmp_path):
    """Windows and Mac have no folder that lies in memory: an empty line there must not become the current folder."""
    (tmp_path / "wi.env").write_text(f"WI_DATA='{tmp_path}'\nWI_MEMORY=''\n")
    s = Settings(_env_file=tmp_path / "wi.env")
    assert s.memory is None and s.quick("ring").is_relative_to(tmp_path)


# --- the lock for phones ------------------------------------------------------------------------------------------


def test_the_lock_is_made_once_and_anew_for_another_wifi(tmp_path):
    from cryptography import x509

    file, now = tmp_path / "lock.pem", dt.datetime.now(dt.UTC)
    assert program.certificate(file, ["192.168.1.7"], now)
    first = file.read_bytes()
    assert not program.certificate(file, ["192.168.1.7"], now) and file.read_bytes() == first, "the phone's yes stays good"
    assert program.certificate(file, ["10.0.0.9"], now), "another Wi-Fi"
    made = x509.load_pem_x509_certificate(file.read_bytes())
    names = made.extensions.get_extension_for_class(x509.SubjectAlternativeName).value
    assert {"10.0.0.9", "192.168.1.7", "127.0.0.1"} <= {str(a) for a in names.get_values_for_type(x509.IPAddress)}
    assert (made.not_valid_after_utc - made.not_valid_before_utc).days <= 825, "phones refuse longer ones"
    assert program.certificate(file, ["10.0.0.9"], now + dt.timedelta(days=780)), "before it runs out"
    ssl.create_default_context(ssl.Purpose.CLIENT_AUTH).load_cert_chain(file)
    if sys.platform != "win32":
        assert file.stat().st_mode & 0o077 == 0, "the key inside is for nobody else"


# --- a slow and shaky line ----------------------------------------------------------------------------------------------


def test_a_download_goes_on_where_the_line_broke_off(tmp_path):
    whole, asked = bytes(range(256)) * 4000, []

    class Shaky(http.server.BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def do_GET(self):
            asked.append(self.headers.get("Range"))
            start = int(re.sub(r"\D", "", asked[-1] or "0"))
            self.send_response(206 if start else 200)
            self.send_header("Content-Length", str(len(whole) - start))
            self.end_headers()
            self.wfile.write(whole[start : start + 400_000])  # and then the line breaks
            self.close_connection = True

        def log_message(self, *_):
            pass

    web = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Shaky)
    threading.Thread(target=web.serve_forever, daemon=True).start()
    try:
        said: list[str] = []
        got = doctor.fetch(f"http://127.0.0.1:{web.server_port}/m", tmp_path / "m.onnx", hashlib.sha256(whole).hexdigest(), said.append, wait=0.01)
        assert got.read_bytes() == whole
        assert asked[0] is None and len(asked) == 3 and all(a.startswith("bytes=") for a in asked[1:]), "nothing is fetched twice"
        (tmp_path / "n.part").write_bytes(b"left over from another file")
        with pytest.raises(ValueError, match="not the expected"):
            doctor.fetch(f"http://127.0.0.1:{web.server_port}/m", tmp_path / "n.onnx", hashlib.sha256(whole).hexdigest(), said.append, wait=0.01)
        assert not list(tmp_path.glob("n.*"))
    finally:
        web.shutdown()


# --- measuring ----------------------------------------------------------------------------------------------------------------


def test_a_fast_way_that_sees_something_else_is_not_taken():
    right = [Detection("person", 0.95, (10, 10, 60, 160)), Detection("carton", 0.7, (100, 100, 140, 130)), Detection("carton", 0.3, (1, 1, 9, 9))]
    nearly = [Detection("person", 0.93, (11, 10, 60, 161)), Detection("carton", 0.66, (100, 101, 140, 130))]
    assert doctor.same_sight(right, nearly)
    assert not doctor.same_sight(right, nearly[:1]), "it missed a carton"
    assert not doctor.same_sight(right, [*nearly, Detection("person", 0.9, (300, 10, 350, 160))]), "it saw somebody who is not there"
    assert not doctor.same_sight(right, [nearly[0], Detection("carton", 0.7, (110, 100, 150, 130))]), "in another place"


def test_the_first_measurement_is_short_and_leaves_the_computer_usable():
    for cores in (2, 4, 8, 16):
        ways = doctor.quick_ways(cores, True)
        assert len(ways) <= 5
        assert all(w.threads * w.detectors <= max(1, cores // 2) for w in ways if w.device == "CPU" and w.backend == "openvino")


# --- the whole thing -----------------------------------------------------------------------------------------------------------------


@pytest.fixture
def window(tmp_path, monkeypatch, capfd):
    """Opens windows of `wi start` on the same folder, one after the other."""
    if not folders():
        pytest.skip("no PostgreSQL programs here")
    if MODEL.exists():  # else it is fetched, as on a new computer
        (tmp_path / "home" / "data" / "embed").mkdir(parents=True)
        shutil.copy(MODEL, tmp_path / "home" / "data" / "embed" / "model.onnx")
    monkeypatch.delenv("WI_ENV_FILE", raising=False)
    open_: list[tuple[threading.Thread, threading.Event, list[int]]] = []

    def begin():
        stop, ended = threading.Event(), []
        t = threading.Thread(target=lambda: ended.append(program.start(tmp_path / "home", None, False, stop)))
        t.start()
        open_.append((t, stop, ended))
        end = time.monotonic() + 150
        while time.monotonic() < end and t.is_alive():
            text = capfd.readouterr().out
            begin.said += text
            if "Leave this window open" in begin.said:
                break
            time.sleep(0.2)
        return stop, t, ended

    begin.said = ""
    begin.home = tmp_path / "home"
    yield begin
    for t, stop, _ in open_:
        stop.set()
        t.join(60)
    for kept in Path("/var/tmp").glob("wi-db-*"):
        if kept.name == f"wi-db-{hashlib.sha256(str(tmp_path / 'home' / 'database').encode()).hexdigest()[:10]}":
            shutil.rmtree(kept, ignore_errors=True)


def ours(home: Path) -> list[psutil.Process]:
    out = []
    for p in psutil.process_iter(["cmdline"]):
        words = p.info["cmdline"] or []
        if words[1:4] == ["-P", "-m", "wi"] and p.environ().get("WI_ENV_FILE", "").startswith(str(home)):
            out.append(p)
    return out


def test_one_command_and_a_phone_becomes_a_camera(window):
    stop, thread, ended = window()
    said = window.said
    assert "READY" in said, said
    s = Settings(_env_file=window.home / "wi.env")
    assert s.laptop and s.safe_port and "**" not in said
    plain, safe = f"http://127.0.0.1:{s.port}", f"https://127.0.0.1:{s.safe_port}"

    # Nobody else on the network can make himself the owner of the new warehouse.
    if outside := s.phone_address():
        with socket.socket() as probe:
            probe.settimeout(1)
            assert probe.connect_ex((outside.split("/")[2].split(":")[0], s.port)) != 0, "the door without a lock is only for this computer"
        r = httpx.post(f"{outside}/api/setup", json={"site": "x", "name": "x", "pin": "482913"}, headers={"X-From": "wi"}, verify=False, trust_env=False)
        assert r.status_code == 403
        assert httpx.get(f"{outside}/api/door", verify=False, trust_env=False).json()["code"] is True, "from outside the page asks for the setup code"
    assert httpx.get(f"{plain}/api/door", trust_env=False).json()["code"] is False, "on this computer it does not"

    got = visit(plain, FILM)
    assert got["movement"]["direction"] in ("in", "out", "inside") and got["movement"]["score"] > 0.5
    phone = Visitor(safe)
    phone.come_in()
    assert phone.ask("GET", "/api/cameras")[0]["status"] == "ok"
    site = phone.ask("GET", "/api/now")
    assert site["open"] is True, "somebody who tries it at midnight is not told about a visit after hours"

    # A program that breaks comes back by itself.
    [work] = [p for p in ours(window.home) if p.cmdline()[4] == "work"]
    work.kill()
    end = time.monotonic() + 20
    while time.monotonic() < end and not [p for p in ours(window.home) if p.cmdline()[4] == "work" and p.pid != work.pid]:
        time.sleep(0.2)
    assert len(ours(window.home)) == 3

    # A second window on the same records only shows where the first one is.
    second, told = threading.Event(), []
    told.append(program.start(window.home, None, False, second))
    assert told == [0] and phone.ask("GET", "/api/door")["ready"]

    stop.set()
    thread.join(60)
    assert ended == [0] and not ours(window.home), "nothing is left running"
    with pytest.raises(httpx.ConnectError):
        httpx.get(f"{plain}/api/door", timeout=2)

    # The next day everything is still there, and the numbers after the address are the same.
    window.said = ""
    window()
    assert "known" in window.said, "the computer is not measured again"
    after = Settings(_env_file=window.home / "wi.env")
    assert (after.port, after.safe_port) == (s.port, s.safe_port)
    again = Visitor(plain)
    again.come_in()
    assert [m["id"] for m in again.movements()][-1] == got["movement"]["id"]
