"""The `wi` command: installing, copies, a forgotten PIN, and the check of the whole computer."""

from __future__ import annotations

import argparse
import base64
import io
import socket
import threading
import time
import uuid
from pathlib import Path

import httpx
import psycopg
import pytest

from wi import cli, doctor
from wi.config import Settings


def address(cluster: str, name: str, user: str = "postgres", password: str = "") -> str:
    head, _, _ = cluster.rpartition("/")
    return f"{head.replace('//postgres@', f'//{user}{":" + password if password else ""}@')}/{name}"


def settings_for(cluster: str, folder: Path, name: str, **more) -> Settings:
    return Settings(_env_file=None, **{"admin_db": address(cluster, name), "app_db": address(cluster, name, "wi_app", "a%20b%2Fc%25"), "worker_db": address(cluster, name, "wi_worker"), "data": folder / "data", "web": folder / "web", **more})


@pytest.fixture
def fresh(cluster, tmp_path, monkeypatch):
    """Settings of a computer on which nothing is installed yet."""
    name = f"wi_cli_{uuid.uuid4().hex[:8]}"
    s = settings_for(cluster, tmp_path, name)
    monkeypatch.setattr(cli, "settings", lambda: s)
    return s


def run(*words: str) -> int:
    return cli.main(list(words))


def one(url: str, sql: str, *values):
    with psycopg.connect(url) as db:
        return db.execute(sql, values).fetchone()[0]


def test_installing_twice(fresh):
    assert run("migrate") == 0
    assert run("migrate") == 0
    assert one(fresh.admin_db, "select count(*) from wi_meta.migration") >= 7
    assert one(fresh.app_db, "select current_user") == "wi_app"


def test_a_copy_can_be_put_back(cluster, world, tmp_path, monkeypatch):
    s = settings_for(cluster, tmp_path, world.urls["postgres"].rpartition("/")[2])
    monkeypatch.setattr(cli, "settings", lambda: s)
    world.app.call("stock_opening", world.owner, world.products["soap"], 48, 7, 3)
    assert run("backup") == 0
    [file] = (s.data / "backups").glob("*.dump")
    assert file.stat().st_mode & 0o077 == 0
    assert world.app.value("select at from wi.bookmark where name = 'backup'") > 0

    assert run("restore", str(file)) == 1, "a warehouse with records is never overwritten"

    other = settings_for(cluster, tmp_path, f"wi_back_{uuid.uuid4().hex[:8]}")
    monkeypatch.setattr(cli, "settings", lambda: other)
    assert run("restore", str(file)) == 0
    assert one(other.admin_db, "select pieces from wi.stock where name = 'Soap'") == 7 * 48 + 3
    assert one(other.admin_db, "select count(*) from wi.event") == world.app.value("select count(*) from wi.event")
    assert one(other.admin_db, "select has_function_privilege('wi_worker', p.oid, 'execute') from pg_proc p where proname = 'stock_opening'") is False


def test_only_the_last_copies_are_kept(cluster, world, tmp_path, monkeypatch):
    s = settings_for(cluster, tmp_path, world.urls["postgres"].rpartition("/")[2])
    monkeypatch.setattr(cli, "settings", lambda: s)
    for i in range(cli.KEEP_BACKUPS + 2):
        (s.folder("backups") / f"records-2020-01-{i + 1:02}-0100.dump").write_bytes(b"old")
    assert run("backup") == 0
    left = sorted(p.name for p in (s.data / "backups").glob("*.dump"))
    assert len(left) == cli.KEEP_BACKUPS
    assert "records-2020-01-01-0100.dump" not in left


def test_a_forgotten_pin(cluster, world, tmp_path, monkeypatch, caplog):
    s = settings_for(cluster, tmp_path, world.urls["postgres"].rpartition("/")[2])
    monkeypatch.setattr(cli, "settings", lambda: s)
    for text, code in (("12\n", 1), ("123456\n", 1), ("592716\n", 0)):
        monkeypatch.setattr("sys.stdin", io.StringIO(text))
        assert run("new-pin", "owner") == code
    assert world.app.call("sign_in", world.people["owner"], "592716", "t" * 40, "phone")["ok"]
    assert world.app.value("select count(*) from wi.session where person_id = %s and revoked_at is null", (world.people["owner"],)) == 1, "the other phones were signed out"
    assert world.app.value("select count(*) from wi.event where kind = 'pin_reset'") == 1
    monkeypatch.setattr("sys.stdin", io.StringIO("592716\n"))
    assert run("new-pin", "nobody") == 1


def test_keys_for_notices(capsys):
    assert run("keys") == 0
    lines = dict(x.split("=", 1) for x in capsys.readouterr().out.split())
    raw = lambda k: base64.urlsafe_b64decode(lines[k].strip("'") + "==")  # noqa: E731
    assert (len(raw("WI_PUSH_PRIVATE_KEY")), len(raw("WI_PUSH_PUBLIC_KEY"))) == (32, 65)


def test_the_web_server_has_two_doors_and_stops_when_told(cluster, world, tmp_path):
    ports = []
    for _ in range(2):
        with socket.socket() as free:
            free.bind(("127.0.0.1", 0))
            ports.append(free.getsockname()[1])
    s = Settings(_env_file=None, app_db=world.urls["wi_app"], data=tmp_path / "data", web=tmp_path / "web", port=ports[0], outside_port=ports[1])
    stop = threading.Event()
    t = threading.Thread(target=cli.run_web, args=(s, stop))
    t.start()
    try:
        end = time.monotonic() + 15
        while True:
            try:
                assert httpx.get(f"http://127.0.0.1:{ports[0]}/api/door").json()["ready"] is True
                break
            except httpx.TransportError:
                assert time.monotonic() < end
                time.sleep(0.05)
        assert httpx.get(f"http://127.0.0.1:{ports[1]}/api/door").status_code == 404, "from outside only WhatsApp is answered"
    finally:
        stop.set()
        t.join(10)
    assert not t.is_alive()


def test_a_changed_setting_starts_the_programs_again(tmp_path, monkeypatch):
    file = tmp_path / "wi.env"
    file.write_text("WI_PORT=8080\n")
    monkeypatch.setenv("WI_ENV_FILE", str(file))
    monkeypatch.setattr(cli, "LOOK_EVERY", 0.05)
    stop = cli.until_stopped()
    assert not stop.wait(0.3)
    file.write_text("WI_PORT=80800\n")
    assert stop.wait(3)


# --- the check ------------------------------------------------------------------------------------------------


def looked(s: Settings) -> dict[str, doctor.Found]:
    return {f.what: f for f in doctor.look(s)}


def test_the_doctor_on_a_new_computer(fresh, capsys):
    found = looked(fresh)
    assert found["Database"].mark == doctor.BAD
    run("migrate")
    found = looked(fresh)
    assert found["Database"].mark == doctor.GOOD
    assert found["Stock is protected"].mark == doctor.GOOD
    assert found["Record seal"].mark == doctor.GOOD
    assert found["Warehouse"].mark == doctor.LOOK
    assert found["Screens"].mark == doctor.BAD
    assert doctor.check(fresh) == 1
    assert "to fix." in capsys.readouterr().out


def test_the_doctor_sees_a_right_that_should_not_be(cluster, world, tmp_path):
    s = settings_for(cluster, tmp_path, world.urls["postgres"].rpartition("/")[2])
    assert looked(s)["Stock is protected"].mark == doctor.GOOD
    world.admin.run("grant execute on function wi.dispatch_close to wi_worker")
    assert looked(s)["Stock is protected"].mark == doctor.BAD


def test_all_closed_functions_exist(world):
    known = {r["proname"] for r in world.app.all("select proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where nspname = 'wi'")}
    assert set(doctor.CLOSED) <= known


def test_the_doctor_tries_each_camera(cluster, world, tmp_path):
    s = settings_for(cluster, tmp_path, world.urls["postgres"].rpartition("/")[2])
    world.app.insert("camera", {"name": "Gate", "kind": "file", "main_url": "/nowhere.mp4", "sub_url": "/nowhere.mp4", "is_gate": True})
    assert looked(s)["Camera Gate"].mark == doctor.BAD


def test_the_doctor_knows_that_a_phone_is_not_called_but_calls(cluster, world, tmp_path):
    s = settings_for(cluster, tmp_path, world.urls["postgres"].rpartition("/")[2])
    phone = world.app.insert("camera", {"name": "Phone", "kind": "device", "key_hash": b"x" * 32, "main_url": "", "sub_url": ""})
    found = looked(s)
    assert found["Camera Phone"].mark == doctor.LOOK, "it is quiet now, but nothing is broken"
    assert found["Watching"].mark == doctor.LOOK
    world.admin.run("insert into wi.camera_health (camera_id, status, checked_at) values (%s, 'ok', now())", (phone["id"],))
    found = looked(s)
    assert found["Camera Phone"].mark == doctor.GOOD
    assert found["Watching"].mark == doctor.GOOD, "the camera program shows by its cameras that it is alive"


@pytest.mark.parametrize("cores", [1, 2, 4, 8])
def test_one_core_stays_free(cores):
    for w in doctor.ways(cores, graphics=False):
        assert w.threads * w.detectors <= max(1, cores - 1)


def test_the_fastest_way_wins_and_among_equals_the_one_that_answers_sooner():
    w = [doctor.Way("openvino", "CPU", 1, 3), doctor.Way("openvino", "CPU", 3, 1), doctor.Way("onnxruntime", "CPU", 3, 1)]
    assert doctor.best([doctor.Speed(w[0], 20, 0.15), doctor.Speed(w[1], 19.5, 0.05), doctor.Speed(w[2], 8, 0.02)]).way == w[1]
    assert doctor.best([doctor.Speed(w[0], 30, 0.15), doctor.Speed(w[1], 19.5, 0.05)]).way == w[0]


def test_a_downloaded_model_must_be_the_expected_one(tmp_path):
    import hashlib
    from http.server import BaseHTTPRequestHandler, HTTPServer

    class Shop(BaseHTTPRequestHandler):
        def do_GET(self):
            self.send_response(200)
            self.end_headers()
            self.wfile.write(b"model")

        def log_message(self, *_):
            pass

    server = HTTPServer(("127.0.0.1", 0), Shop)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{server.server_port}/m"
    with pytest.raises(ValueError, match="not the expected file"):
        doctor.fetch(url, tmp_path / "m" / "model.onnx", "0" * 64)
    assert not list((tmp_path / "m").iterdir())
    target = doctor.fetch(url, tmp_path / "m" / "model.onnx", hashlib.sha256(b"model").hexdigest())
    server.shutdown()
    assert doctor.fetch(url, target, hashlib.sha256(b"model").hexdigest()).read_bytes() == b"model", "the second time nothing is downloaded"


def test_every_command_has_a_line_of_help():
    for name, work in cli.COMMANDS.items():
        assert (work.__doc__ or "").strip(), name
    with pytest.raises(SystemExit):
        cli.main([])
    assert isinstance(argparse.Namespace(), argparse.Namespace)
