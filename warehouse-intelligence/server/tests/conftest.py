"""A throwaway Postgres for the whole test run, and a fresh database for every test that wants one."""

from __future__ import annotations

import os
import secrets
import shutil
import socket
import subprocess
import tempfile
import uuid
from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import Path

import psycopg
import pytest

from wi.db import Database
from wi.db.migrate import migrate


def _bin() -> Path:
    for folder in sorted(Path("/usr/lib/postgresql").glob("*/bin"), reverse=True):
        if (folder / "initdb").exists():
            return folder
    found = shutil.which("initdb")
    if not found:
        pytest.skip("Postgres server tools are not installed", allow_module_level=True)
    return Path(found).parent


@pytest.fixture(scope="session")
def cluster() -> Iterator[str]:
    """Address of a server where we may create databases (WI_TEST_ADMIN_URL uses an existing one)."""
    if given := os.environ.get("WI_TEST_ADMIN_URL"):
        yield given
        return
    tools, home = _bin(), Path(tempfile.mkdtemp(prefix="wi-pg-"))
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    run_as = ["runuser", "-u", "postgres", "--"] if os.geteuid() == 0 else []
    if run_as:
        shutil.chown(home, "postgres")
    subprocess.run([*run_as, tools / "initdb", "-D", home / "data", "-U", "postgres", "-A", "trust", "-E", "UTF8", "--locale=C.UTF-8"], check=True, capture_output=True)
    options = f"-p {port} -c listen_addresses=127.0.0.1 -c unix_socket_directories={home} -c fsync=off -c synchronous_commit=off -c full_page_writes=off -c max_connections=200"
    subprocess.run([*run_as, tools / "pg_ctl", "-D", home / "data", "-w", "-o", options, "-l", home / "log", "start"], check=True, capture_output=True)
    try:
        yield f"postgresql://postgres@127.0.0.1:{port}/postgres"
    finally:
        subprocess.run([*run_as, tools / "pg_ctl", "-D", home / "data", "-m", "immediate", "stop"], capture_output=True, check=False)
        shutil.rmtree(home, ignore_errors=True)


def _at(url: str, database: str, user: str = "postgres") -> str:
    head, _, _ = url.rpartition("/")
    return f"{head.replace('//postgres@', f'//{user}@')}/{database}"


@pytest.fixture(scope="session")
def template(cluster: str) -> str:
    name = f"wi_template_{uuid.uuid4().hex[:8]}"
    with psycopg.connect(cluster, autocommit=True) as db:
        db.execute(f'create database "{name}"')
    migrate(_at(cluster, name), log=lambda _: None)
    with psycopg.connect(cluster, autocommit=True) as db:
        db.execute("alter role wi_app login")
        db.execute("alter role wi_worker login")
    return name


@dataclass
class World:
    """A new warehouse with an owner, a supervisor, a worker, places and three products."""

    admin: Database
    app: Database
    worker: Database
    urls: dict[str, str]
    owner: str
    supervisor: str
    hand: str
    people: dict[str, str]
    zones: dict[str, str]
    products: dict[str, str]
    supplier: str
    customer: str

    def labels(self, count: int) -> list[str]:
        return [row["code"] for row in self.app.all("select * from wi.labels_print(%s, %s) order by code", (self.owner, count))]

    def stock(self, product: str) -> dict:
        row = self.app.one("select * from wi.stock where product_id = %s", (self.products[product],))
        assert row is not None
        return row

    def sign_in(self, person: str, pin: str) -> str:
        token = secrets.token_urlsafe(32)
        result = self.app.call("sign_in", person, pin, token, "test phone")
        assert result["ok"], result
        return token


@pytest.fixture
def world(cluster: str, template: str) -> Iterator[World]:
    name = f"wi_{uuid.uuid4().hex[:12]}"
    with psycopg.connect(cluster, autocommit=True) as db:
        db.execute(f'create database "{name}" template "{template}"')
    urls = {role: _at(cluster, name, role) for role in ("postgres", "wi_app", "wi_worker")}
    admin, app, worker = (Database(urls[r], max_size=6).open() for r in ("postgres", "wi_app", "wi_worker"))
    try:
        owner_id = app.call("setup", "Test godown", "Owner", "482913", "+923001112233")
        w = World(admin, app, worker, urls, "", "", "", {"owner": str(owner_id)}, {}, {}, "", "")
        w.owner = w.sign_in(str(owner_id), "482913")
        for key, role, pin in (("supervisor", "supervisor", "730184"), ("hand", "worker", "4826")):
            person = app.call("person_save", w.owner, None, key.title(), role, None, "en", None, True, pin)
            w.people[key] = person["id"]
            setattr(w, key, w.sign_in(person["id"], pin))
        with app.tx() as tx:
            for key, kind in (("gate", "gate"), ("receiving", "receiving"), ("rack a", "storage"), ("rack b", "storage"), ("table", "opening")):
                w.zones[key] = str(tx.insert("zone", {"name": key, "kind": kind})["id"])
            for key, pack in (("soap", 48), ("tea", 24), ("shampoo", 12)):
                w.products[key] = str(tx.insert("product", {"name": key.title(), "pieces_per_carton": pack})["id"])
            w.supplier = str(tx.insert("supplier", {"name": "Karachi Traders"})["id"])
            w.customer = str(tx.insert("customer", {"name": "Bismillah Store"})["id"])
        yield w
    finally:
        for db in (admin, app, worker):
            db.close()
        with psycopg.connect(cluster, autocommit=True) as db:
            db.execute(f'drop database "{name}" with (force)')


# --- the web server on the database of this test ------------------------------------------------------


@pytest.fixture
def server(world, tmp_path):
    from web import web

    with web(world, tmp_path) as client:
        yield client


@pytest.fixture
def owner(server, world):
    from web import Phone

    return Phone(server, world.owner)


@pytest.fixture
def boss(server, world):
    from web import Phone

    return Phone(server, world.supervisor)


@pytest.fixture
def hand(server, world):
    from web import Phone

    return Phone(server, world.hand)
