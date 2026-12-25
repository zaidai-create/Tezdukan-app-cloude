"""Database access: plain SQL over a connection pool, and business errors with stable codes."""

from __future__ import annotations

import json
from collections.abc import Iterator, Sequence
from contextlib import contextmanager
from typing import Any

import psycopg
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb, set_json_dumps
from psycopg_pool import ConnectionPool

Row = dict[str, Any]


def _dumps(value: Any) -> str:
    return json.dumps(value, default=str, ensure_ascii=False)


set_json_dumps(_dumps)


class RuleError(Exception):
    """A rule of the warehouse was broken. `code` is stable; `message` is plain English."""

    def __init__(self, code: str, message: str, detail: dict[str, Any] | None = None):
        super().__init__(message)
        self.code, self.message, self.detail = code, message, detail or {}

    @classmethod
    def of(cls, error: psycopg.Error) -> RuleError | None:
        state = error.sqlstate or ""
        if state.startswith("WI"):
            try:
                detail = json.loads(error.diag.message_detail or "{}")
            except ValueError:
                detail = {}
            return cls(state, error.diag.message_primary or "", detail)
        return None


class Tx:
    """One transaction. Everything in it is saved together or not at all."""

    def __init__(self, connection: psycopg.Connection[Row]):
        self.connection = connection

    def _execute(self, sql: str, params: Sequence[Any] | dict[str, Any] | None) -> psycopg.Cursor[Row]:
        try:
            return self.connection.execute(sql, params)
        except psycopg.Error as error:
            raise (RuleError.of(error) or error) from None

    def all(self, sql: str, params: Sequence[Any] | dict[str, Any] | None = None) -> list[Row]:
        return self._execute(sql, params).fetchall()

    def one(self, sql: str, params: Sequence[Any] | dict[str, Any] | None = None) -> Row | None:
        return self._execute(sql, params).fetchone()

    def value(self, sql: str, params: Sequence[Any] | dict[str, Any] | None = None) -> Any:
        row = self.one(sql, params)
        return next(iter(row.values())) if row else None

    def run(self, sql: str, params: Sequence[Any] | dict[str, Any] | None = None) -> int:
        return self._execute(sql, params).rowcount

    def call(self, function: str, *args: Any) -> Any:
        """Call `wi.<function>`. Returns a row for a composite result, else the plain value."""
        marks = ", ".join(["%s"] * len(args))
        row = self.one(f"select * from wi.{function}({marks})", [Jsonb(a) if isinstance(a, dict | list) else a for a in args])
        if row is None:
            return None
        return row[function] if list(row) == [function] else row

    def insert(self, table: str, values: Row, returning: str = "*") -> Row:
        names = ", ".join(values)
        marks = ", ".join(["%s"] * len(values))
        row = self.one(
            f"insert into wi.{table} ({names}) values ({marks}) returning {returning}",
            [Jsonb(v) if isinstance(v, dict | list) else v for v in values.values()],
        )
        assert row is not None
        return row

    def update(self, table: str, row_id: Any, values: Row) -> int:
        sets = ", ".join(f"{name} = %s" for name in values)
        return self.run(
            f"update wi.{table} set {sets} where id = %s",
            [*[Jsonb(v) if isinstance(v, dict | list) else v for v in values.values()], row_id],
        )


class Database:
    def __init__(self, url: str, max_size: int = 8):
        self.url = url
        self.pool: ConnectionPool[psycopg.Connection[Row]] = ConnectionPool(
            url,
            min_size=1,
            max_size=max_size,
            open=False,
            kwargs={"row_factory": dict_row, "options": "-c search_path=wi,pg_catalog -c timezone=UTC"},
        )

    def open(self, patience: float = 20) -> Database:
        self.pool.open(wait=True, timeout=patience)
        return self

    def close(self) -> None:
        self.pool.close()

    @contextmanager
    def tx(self) -> Iterator[Tx]:
        try:
            with self.pool.connection() as connection, connection.transaction():
                yield Tx(connection)
        except psycopg.Error as error:  # raised at commit by deferred checks
            raise (RuleError.of(error) or error) from None

    # Shortcuts for a single statement.
    def all(self, sql: str, params: Any = None) -> list[Row]:
        with self.tx() as tx:
            return tx.all(sql, params)

    def one(self, sql: str, params: Any = None) -> Row | None:
        with self.tx() as tx:
            return tx.one(sql, params)

    def value(self, sql: str, params: Any = None) -> Any:
        with self.tx() as tx:
            return tx.value(sql, params)

    def run(self, sql: str, params: Any = None) -> int:
        with self.tx() as tx:
            return tx.run(sql, params)

    def call(self, function: str, *args: Any) -> Any:
        with self.tx() as tx:
            return tx.call(function, *args)

    def insert(self, table: str, values: Row, returning: str = "*") -> Row:
        with self.tx() as tx:
            return tx.insert(table, values, returning)

    def update(self, table: str, row_id: Any, values: Row) -> int:
        with self.tx() as tx:
            return tx.update(table, row_id, values)
