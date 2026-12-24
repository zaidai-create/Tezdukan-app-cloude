"""Applies the numbered SQL files once each, in order, and refuses if an applied file was edited."""

from __future__ import annotations

import hashlib
from pathlib import Path

import psycopg
from psycopg import sql

FOLDER = Path(__file__).parent / "migrations"


def migrate(admin_url: str, log=print) -> list[str]:
    done: list[str] = []
    with psycopg.connect(admin_url, autocommit=True) as db:
        db.execute("create schema if not exists wi_meta")
        db.execute(
            "create table if not exists wi_meta.migration (name text primary key, sha256 text not null, at timestamptz not null default now())"
        )
        db.execute("select pg_advisory_lock(7413000)")
        applied = dict(db.execute("select name, sha256 from wi_meta.migration").fetchall())
        for file in sorted(FOLDER.glob("*.sql")):
            text = file.read_text(encoding="utf-8")
            digest = hashlib.sha256(text.encode()).hexdigest()
            if file.name in applied:
                if applied[file.name] != digest:
                    raise RuntimeError(f"{file.name} was changed after it was applied. Add a new file instead.")
                continue
            with db.transaction():
                db.execute(text)  # type: ignore[arg-type]
                db.execute("insert into wi_meta.migration (name, sha256) values (%s, %s)", (file.name, digest))
            done.append(file.name)
            log(f"applied {file.name}")
    return done


def set_role_password(admin_url: str, role: str, password: str) -> None:
    with psycopg.connect(admin_url, autocommit=True) as db:
        db.execute(sql.SQL("alter role {} login password {}").format(sql.Identifier(role), sql.Literal(password)))
