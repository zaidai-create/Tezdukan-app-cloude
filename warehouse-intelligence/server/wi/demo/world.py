"""An invented warehouse with a month of life, to look around in and to test the screens with.

Every person, shop, number and bill in it is made up. The records are not written directly: a pretend
phone does everything through the same door as a real one, so the demo can hold nothing that the real
system would refuse. Afterwards the clock of each step is turned back to the day it stands for."""

from __future__ import annotations

import datetime as dt
import logging
import random
import secrets
import uuid
from collections.abc import Callable, Iterator, Sequence
from contextlib import contextmanager
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import numpy as np

from ..config import Settings
from ..core import matching
from ..core.clock import local
from ..db import Database
from ..documents import intake
from ..documents.read import Reader
from ..learning import ask
from ..learning.loop import Learner
from . import bills
from .pool import Pool

log = logging.getLogger("wi.demo")
PINS = {"Kamran": "482913", "Sajid": "730184", "Bilal": "4826", "Naveed": "5937", "Imran": "6048"}
OPEN, CLOSE = 9, 19
M, S = dt.timedelta(minutes=1), dt.timedelta(seconds=1)


@dataclass(frozen=True)
class Good:
    name: str
    group: str
    pack: int
    cost: float  # rupees a piece
    home: str
    label: bool
    supplier: int
    weekly: int  # cartons that leave in a week
    on_bill: str | None = None  # how the supplier writes it


GOODS = [
    Good("Gulab Beauty Soap 100g", "Soap", 48, 62.0, "Soap corner", True, 0, 26, "Rose Beauty Soap 100g"),
    Good("Lemon Dish Wash Bar 200g", "Soap", 36, 48.5, "Soap corner", False, 0, 18),
    Good("Mint Toothpaste 75g", "Personal care", 72, 96.0, "Soap corner", True, 0, 9),
    Good("Herbal Shampoo 185ml", "Personal care", 12, 312.0, "Wall side", True, 1, 14),
    Good("Almond Hair Oil 100ml", "Personal care", 48, 165.0, "Wall side", True, 1, 7, "Hair Oil Almond 100ml"),
    Good("Baby Diapers Medium 40s", "Baby", 6, 1190.0, "Wall side", True, 1, 11),
    Good("Black Tea Classic 190g", "Grocery", 24, 385.0, "Tea side", True, 2, 16),
    Good("Cream Biscuits Family Pack", "Grocery", 24, 85.0, "Tea side", False, 2, 31),
    Good("Instant Noodles Chicken 65g", "Grocery", 60, 47.5, "Tea side", False, 2, 22),
    Good("Tomato Ketchup 800g", "Grocery", 12, 345.0, "Middle heap", True, 3, 12),
    Good("Cooking Oil Pouch 1L", "Grocery", 12, 545.0, "Back wall", True, 3, 24),
    Good("Mango Juice 200ml", "Drinks", 27, 52.0, "Back wall", False, 3, 28),
    Good("Washing Powder 1kg", "Laundry", 12, 410.0, "Middle heap", True, 4, 19),
    Good("Tissue Box 150s", "Paper", 48, 128.0, "Door side", False, 4, 6),
    Good("Mosquito Coil 10s", "Household", 60, 75.0, "Door side", False, 4, 5),
]
SUPPLIERS = [("Noor Distribution Co", "0301 2223344", "a"), ("Rehmat Enterprises", "0302 3334455", "d"), ("Blue River Wholesale", "0303 4445566", "e"), ("Sample Traders Karachi", "0304 5556677", "b"), ("City Star Distributors", "0305 6667788", "c")]
CUSTOMERS = [("Bismillah General Store", "0311 1112233"), ("Al Madina Mart", "0312 2223344"), ("Faisal Karyana", "0313 3334455"), ("New City Superstore", "0314 4445566"), ("Hira Traders", "0315 5556677"), ("Corner Shop Block 5", "0316 6667788")]
ZONES = {  # metres on the floor of the hall, 12 × 9: a basement as there are many, with the door at the left of the plan
    "Gate": ("gate", [[0, 2.95], [1.3, 2.95], [1.3, 6.25], [0, 6.25]]),
    "Receiving": ("receiving", [[1.5, 2.2], [4.5, 2.2], [4.5, 4.4], [1.5, 4.4]]),
    "Dispatch": ("dispatch", [[1.5, 4.7], [3.0, 4.7], [3.0, 7.1], [1.5, 7.1]]),
    "Soap corner": ("storage", [[1.0, 0.1], [5.4, 0.1], [5.4, 2.0], [1.0, 2.0]]),
    "Tea side": ("storage", [[5.6, 0.1], [11.7, 0.1], [11.7, 2.5], [5.6, 2.5]]),
    "Middle heap": ("storage", [[5.3, 4.8], [7.7, 4.8], [7.7, 6.6], [5.3, 6.6]]),
    "Back wall": ("storage", [[8.5, 3.2], [11.7, 3.2], [11.7, 6.9], [8.5, 6.9]]),
    "Wall side": ("storage", [[6.1, 7.5], [11.7, 7.5], [11.7, 9.1], [6.1, 9.1]]),
    "Opening table": ("opening", [[3.2, 7.2], [4.9, 7.2], [4.9, 9.1], [3.2, 9.1]]),
    "Door side": ("storage", [[0.4, 7.3], [3.0, 7.3], [3.0, 9.1], [0.4, 9.1]]),
}
STORES = [z for z, (kind, _) in ZONES.items() if kind == "storage"]


@dataclass(frozen=True)
class Eye:
    """Where a camera hangs, where it looks (metres on the plan and above the floor) and how wide it sees."""

    stand: tuple[float, float, float]
    look: tuple[float, float, float]
    wide: float
    gate: bool = False

    def put(self, x: float, y: float, z: float = 0.0) -> tuple[float, float] | None:
        """A spot of the plan in the 16:9 picture, 0..1."""
        # The plan is drawn from above with y pointing down the page, so left and right change places.
        real = lambda p: np.array([p[1], p[0], p[2]], float)  # noqa: E731
        eye = real(self.stand)
        ahead = real(self.look) - eye
        ahead /= np.linalg.norm(ahead)
        right = np.cross(ahead, [0, 0, 1.0])
        right /= np.linalg.norm(right)
        down = np.cross(ahead, right)
        ray = real((x, y, z)) - eye
        depth = float(ray @ ahead)
        if depth < 0.2:
            return None
        f = 0.5 / np.tan(np.radians(self.wide / 2))
        return float(0.5 + f * float(ray @ right) / depth), float(0.5 + f * float(ray @ down) / depth * 16 / 9)


# The same places as in the films, so that plan and picture show the same hall.
CAMERAS = {
    "Gate": Eye((5.6, 8.5, 3.05), (-0.4, 4.25, 0.75), 82, True),
    "Middle heap": Eye((0.35, 2.2, 3.0), (6.4, 5.5, 0.7), 84),
    "Tea side": Eye((3.35, 4.7, 3.0), (8.4, 1.3, 0.7), 84),
    "Opening table": Eye((0.5, 5.5, 3.0), (4.6, 7.9, 0.7), 84),
    "Back wall": Eye((11.6, 8.5, 3.05), (4.6, 4.0, 0.6), 82),
    "Street": Eye((-0.5, 1.2, 3.3), (-3.6, 5.2, 0.6), 88),
}
# Which camera sees a place best.
WATCHED_BY = {"Gate": "Gate", "Receiving": "Gate", "Dispatch": "Gate", "Soap corner": "Tea side", "Tea side": "Tea side", "Middle heap": "Middle heap", "Back wall": "Back wall", "Wall side": "Back wall",
              "Opening table": "Opening table", "Door side": "Opening table"}
DOOR = ((0.05, 2.95), (0.05, 6.25), (1.2, 4.6))  # its two ends, and a spot inside


def floor_points(eye: Eye) -> list[list[float]]:
    """What a person would tie together with the help of the place signs: spots in the picture and on the plan."""
    stand, look = np.array(eye.stand[:2]), np.array(eye.look[:2])
    toward = look - stand
    ahead = toward / np.linalg.norm(toward)
    side = np.array([-ahead[1], ahead[0]])
    out = []
    for far, wide in ((0.62, 1.1), (0.62, -1.1), (1.0, 0.0), (1.35, 1.9), (1.35, -1.9)):
        x, y = stand + toward * far + side * wide
        spot = eye.put(x, y)
        if spot is not None and 0 <= spot[0] <= 1 and 0 <= spot[1] <= 1:
            out.append([round(spot[0], 4), round(spot[1], 4), round(float(x), 2), round(float(y), 2)])
    return out


def seen_shape(polygon: Sequence[Sequence[float]], eye: Eye) -> list[list[float]] | None:
    """A place of the hall as it appears in the picture, cut at the edges."""
    import cv2

    ring: list[tuple[float, float]] = []
    for a, b in zip(polygon, [*polygon[1:], polygon[0]], strict=True):
        for t in np.linspace(0, 1, 12, endpoint=False):
            spot = eye.put(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)
            if spot is not None and abs(spot[0]) < 4 and abs(spot[1]) < 4:
                ring.append(spot)
    if len(ring) < 3:
        return None
    area, cut = cv2.intersectConvexConvex(cv2.convexHull(np.array(ring, np.float32)), np.array([[0, 0], [1, 0], [1, 1], [0, 1]], np.float32))
    if area < 0.008 or cut is None:
        return None
    small = cv2.approxPolyDP(cut, 0.012, True).reshape(-1, 2)
    return [[round(float(np.clip(x, 0, 1)), 4), round(float(np.clip(y, 0, 1)), 4)] for x, y in small] if len(small) >= 3 else None


@dataclass
class World:
    admin: Database
    app: Database
    worker: Database
    s: Settings
    phones: dict[str, Any]
    pool: Pool
    seed: int = 5
    people: dict[str, str] = field(default_factory=dict)
    zones: dict[str, str] = field(default_factory=dict)
    cameras: dict[str, str] = field(default_factory=dict)
    goods: dict[str, str] = field(default_factory=dict)
    suppliers: list[str] = field(default_factory=list)
    customers: list[str] = field(default_factory=list)
    names_known: set[str] = field(default_factory=set)
    site: dict[str, Any] = field(default_factory=dict)
    truth: dict[str, bool] = field(default_factory=dict)  # movement → was it real? Only the pretend owner knows
    bill_number: int = 4100
    today: dt.date = dt.date.min

    def __post_init__(self) -> None:
        self.dice = random.Random(self.seed)
        self._held: list[tuple[dt.datetime, ...]] | None = None
        self.reader = Reader()
        self.learner = Learner(self.worker, self.s)

    # --- the clock ------------------------------------------------------------------------------------------

    @contextmanager
    def step(self, when: dt.datetime, lasts: dt.timedelta = 30 * S) -> Iterator[None]:
        """What happens inside really happens now. Then its times are moved to `when` … `when + lasts`."""
        start = self.admin.value("select clock_timestamp()")
        yield
        move = (start, self.admin.value("select clock_timestamp()"), when, when + lasts)
        if self._held is None:
            self.admin.run("select wi_demo.shift(%s, %s, %s, %s)", move)
        else:
            self._held.append(move)

    @contextmanager
    def one_go(self) -> Iterator[None]:
        """Steps that belong together, such as an approval and the loading that needs it. The clock is turned
        back only when all are done, the last one first; else the approval would have run out weeks ago."""
        self._held = []
        yield
        moves, self._held = self._held, None
        for move in reversed(moves):
            self.admin.run("select wi_demo.shift(%s, %s, %s, %s)", move)

    def at(self, day: dt.date, hour: float) -> dt.datetime:
        from zoneinfo import ZoneInfo

        return dt.datetime.combine(day, dt.time(), ZoneInfo(self.site["timezone"])) + dt.timedelta(hours=hour)

    # --- setting up ---------------------------------------------------------------------------------------------

    def furnish(self) -> None:
        owner = self.phones["Kamran"]
        for name, role, badge in (("Sajid", "supervisor", 1), ("Bilal", "worker", 2), ("Naveed", "worker", 3), ("Imran", "worker", 4)):
            self.people[name] = owner.do("person_save", name=name, role=role, badge=badge, pin=PINS[name], language="ur" if role == "worker" else "en")["id"]
        for name, (kind, floor) in ZONES.items():
            self.zones[name] = owner.post("/api/place", {"name": name, "kind": kind, "floor": floor})["id"]
        for name, phone, _ in SUPPLIERS:
            self.suppliers.append(owner.post("/api/supplier", {"name": name, "phone": phone})["id"])
        for name, phone in CUSTOMERS:
            self.customers.append(owner.post("/api/customer", {"name": name, "phone": phone})["id"])
        for g in GOODS:
            self.goods[g.name] = owner.post("/api/product", {"name": g.name, "category": g.group, "pieces_per_carton": g.pack, "label_cartons": g.label, "low_stock_pieces": g.pack * max(4, round(g.weekly * 0.9)),
                                                            "sale_price_paisa": round(g.cost * 1.12) * 100, "home_zone_id": self.zones[g.home]})["id"]
        for i, g in enumerate(GOODS):
            owner.post(f"/api/product/{self.goods[g.name]}/barcode", {"code": f"896400{1000 + i * 37}{i % 10}", "pieces": 1})
        for name, eye in CAMERAS.items():
            c = self.app.insert("camera", {"name": name, "kind": "file", "main_url": f"demo:{name}", "sub_url": f"demo:{name}", "is_gate": eye.gate, "read_tags": True, "width": 1920, "height": 1080, "view_set_at": dt.datetime.now(dt.UTC)}, "id")["id"]
            self.cameras[name] = str(c)
            zones = [{"zone": self.zones[z], "shape": shape} for z, (_, floor) in ZONES.items() if (shape := seen_shape(floor, eye))]
            line = None
            if eye.gate:
                a, b, inside = (eye.put(*p) for p in DOOR)
                assert a and b and inside
                line = {"a": [round(v, 4) for v in a], "b": [round(v, 4) for v in b], "inside": [round(v, 4) for v in inside]}
            owner.put(f"/api/camera/{c}/drawing", {"zones": zones, "gate_line": line, "floor_points": floor_points(eye)})
            self.worker.run("insert into wi.camera_health (camera_id, status, fps, looked_fps, sharpness, brightness) values (%s, 'ok', 15, 5, 180, 118) on conflict (camera_id) do update set status = 'ok'", (c,))

    def first_stock(self) -> None:
        """Before the first day everything is counted once, and the more valuable cartons get their labels."""
        owner = self.phones["Kamran"]
        labels = self._labels(sum(self._start(g) for g in GOODS if g.label))
        for g in GOODS:
            many, loose = self._start(g), self.dice.choice([0, 0, 5, 9, 14])
            owner.do("stock_opening", product=self.goods[g.name], pack=g.pack, cartons=many, loose=min(loose, g.pack - 1))
            for _ in range(many if g.label else 0):
                owner.do("carton_label", code=labels.pop(), product=self.goods[g.name], pack=g.pack, zone=self.zones[g.home])

    @staticmethod
    def _start(g: Good) -> int:
        return round(g.weekly * 1.4)

    def _labels(self, many: int) -> list[str]:
        out: list[str] = []
        while many > 0:
            batch = self.phones["Kamran"].do("labels_print", count=min(many, 500))
            out += [r["code"] for r in self.app.all("select code from wi.label where batch = %s order by code desc", (batch["batch"],))]
            many -= 500
        return sorted(out, reverse=True)

    # --- deliveries -----------------------------------------------------------------------------------------------------

    def delivery(self, day: dt.date, hour: float, supplier: int, order: list[tuple[Good, int]], *, short: int = 0, broken: int = 0, mistake: float = 0, photo: bool = False, stop: str = "verified") -> str | None:
        """From the bill on WhatsApp to goods on the shelf. `stop` leaves it half done, for today's screens."""
        name, phone, shape = SUPPLIERS[supplier]
        owner, boss, hand = self.phones["Kamran"], self.phones["Sajid"], self.phones[self.dice.choice(["Bilal", "Naveed", "Imran"])]
        self.bill_number += self.dice.randint(3, 19)
        bill = bills.Bill(name, {"a": "INV-{}", "b": "SI/26/{}", "c": "{}", "d": "NDC{}", "e": "{}"}[shape].format(self.bill_number), day, [bills.Line(g.on_bill or g.name, n, g.pack, 0, g.cost) for g, n in order], shape,
                          tax=0.0, phone=phone, mistake=mistake)
        data = bills.photo(bill, seed=self.bill_number, hard=0.35) if photo else bills.pdf(bill)
        with self.step(self.at(day, hour - 1.2), 20 * S):
            doc, _ = intake.receive(self.app, self.s, data, "whatsapp", file_name=f"bill-{self.bill_number}.{'jpg' if photo else 'pdf'}", sender_phone="+92" + phone.replace(" ", "")[1:], sender_name=name)
            invoice = intake.read_document(self.worker, self.s, self.reader, doc["id"])
            self.admin.run("update wi.job set state = 'done', finished_at = now() where kind = 'read_document' and state = 'waiting'")
        if invoice is None:
            return None
        key = str(invoice["id"])
        if stop == "bill":
            return key
        with self.step(self.at(day, hour - 0.8), 90 * S):
            self._confirm(owner, key, order)
        if stop == "confirmed":
            return key
        lines = [(g, n - (short if i == 0 else 0)) for i, (g, n) in enumerate(order)]
        cartons = sum(n for _, n in lines)
        unload = M * (6 + cartons * 0.22)
        with self.step(self.at(day, hour), unload):
            r = hand.do("receiving_open", supplier=self.suppliers[supplier], invoice=key, vehicle=f"{self.dice.choice(['LEA', 'KHI', 'JV'])}-{self.dice.randint(1000, 9999)}")["id"]
            labels = self._labels(sum(n for g, n in lines if g.label))
            fresh: list[tuple[str, Good]] = []
            for i, (g, n) in enumerate(lines):
                if stop == "counting" and i == len(lines) - 1:
                    break
                if g.label:
                    for _ in range(n):
                        hand.do("receiving_label", receiving=r, code=labels[-1], product=self.goods[g.name], pack=g.pack)
                        fresh.append((labels.pop(), g))
                hand.do("receiving_count", receiving=r, product=self.goods[g.name], pack=g.pack, cartons=n, loose=0, damaged=broken if i == 0 else 0)
            if stop != "counting":
                hand.do("receiving_done", receiving=r)
        self._gate(day, hour, unload, "in", cartons, "receiving", r)
        if stop in ("counting", "counted"):
            return key
        with self.step(self.at(day, hour) + unload + 9 * M, 40 * S):
            boss.do("receiving_verify", receiving=r)
        with self.step(self.at(day, hour) + unload + 14 * M, M * max(4, len(fresh) * 0.3)):
            for code, g in fresh:
                hand.do("carton_move_to", code=code, zone=self.zones[g.home])
        for home in {g.home for _, g in fresh}:
            self.labels_read(day, hour + unload.total_seconds() / 3600 + 0.9, [c for c, g in fresh if g.home == home], WATCHED_BY[home], home, 0.35)
        self._inside(day, hour + unload.total_seconds() / 3600 + 0.3, "Receiving", self.dice.choice(STORES), max(2, cartons // 14))
        with self.worker.tx() as tx:
            matching.gate_check(tx, "receiving", r)
        return key

    def _confirm(self, owner: Any, key: str, order: list[tuple[Good, int]]) -> None:
        page = owner.get(f"/api/bill/{key}")
        for line, (g, _) in zip(page["lines"], order, strict=False):
            if line["product_from"] not in ("learned", "person"):
                owner.post(f"/api/bill/{key}/product/{line['id']}?product={self.goods[g.name]}")
        owner.do("invoice_confirm", invoice=key)

    # --- dispatches --------------------------------------------------------------------------------------------------------

    def dispatch(self, day: dt.date, hour: float, customer: int, order: list[tuple[Good, int]], *, stop: str = "closed") -> str | None:
        owner, boss, hand = self.phones["Kamran"], self.phones["Sajid"], self.phones[self.dice.choice(["Bilal", "Naveed", "Imran"])]
        have = {str(r["product_id"]): r for r in self.app.all("select product_id, bulk_cartons, labelled_cartons from wi.stock")}
        order = [(g, min(n, max(0, have[self.goods[g.name]]["labelled_cartons" if g.label else "bulk_cartons"] - 2))) for g, n in order]
        order = [(g, n) for g, n in order if n > 0]
        if not order:
            return None
        cartons = sum(n for _, n in order)
        load = M * (5 + cartons * 0.25)
        with self.one_go():
            with self.step(self.at(day, hour - 0.9), 60 * S):
                d = boss.do("dispatch_create", customer=self.customers[customer], vehicle=f"{self.dice.choice(['LEA', 'KHI', 'JV'])}-{self.dice.randint(1000, 9999)}", driver=self.dice.choice(["Aslam", "Rafiq", "Waseem"]),
                            lines=[{"product": self.goods[g.name], "pack": g.pack, "cartons": n, "price_paisa": round(g.cost * 1.12) * 100} for g, n in order])["id"]
            if stop == "draft":
                return d
            with self.step(self.at(day, hour - 0.6), 5 * S):
                owner.do("dispatch_authorise", dispatch=d)
            if stop == "authorised":
                return d
            with self.step(self.at(day, hour), load):
                for i, (g, n) in enumerate(order):
                    many = n // 2 if stop == "loading" and i == len(order) - 1 else n
                    if g.label:
                        for r in self.app.all("select code from wi.carton_now where product_id = %s and state = 'sealed' order by code limit %s", (self.goods[g.name], many)):
                            hand.do("dispatch_load_carton", dispatch=d, code=r["code"])
                    elif many:
                        hand.do("dispatch_load_count", dispatch=d, product=self.goods[g.name], pack=g.pack, cartons=many)
                if stop != "loading":
                    hand.do("dispatch_close", dispatch=d)
        self._gate(day, hour, load, "out", cartons, "dispatch", d)
        self._inside(day, hour - 0.3, self.dice.choice(STORES), "Dispatch", max(2, cartons // 12))
        if stop != "loading":
            with self.worker.tx() as tx:
                matching.gate_check(tx, "dispatch", d)
        return d

    # --- what the cameras saw ---------------------------------------------------------------------------------------------------

    def _gate(self, day: dt.date, hour: float, lasts: dt.timedelta, direction: str, cartons: int, kind: str, key: str) -> None:
        """People carry one or two cartons at a time; a camera misses some and sometimes sees one too many."""
        trips = max(1, round(cartons / 1.5))
        shown = min(trips, 60)
        start = self.at(day, hour)
        for i in range(shown):
            if self.dice.random() < 0.08:
                continue
            self.seen(start + lasts * ((i + self.dice.random() * 0.8) / shown), direction, "Receiving" if direction == "in" else "Dispatch", "Gate", matched=(kind, key), cartons=1 if self.dice.random() < 0.55 else 2)

    def _inside(self, day: dt.date, hour: float, a: str, b: str, many: int) -> None:
        for i in range(min(many, 8)):
            self.seen(self.at(day, hour) + M * (i * 1.4 + self.dice.random()), "inside", a, b)

    def seen(self, at: dt.datetime, direction: str, a: str, b: str, *, matched: tuple[str, str] | None = None, cartons: int = 1, real: bool | None = None, state: str | None = None, camera: str | None = None) -> str:
        """One movement as the camera process writes it. `real` is the truth, known only to the pretend owner."""
        from_zone, to_zone = (b, a) if direction == "in" else (a, b)
        real = self.dice.random() < 0.93 if real is None else real
        film = self.pool.take(real, self.dice, direction)
        score, verdict, features = self.pool.seen(film, self.dice)
        end = at + dt.timedelta(seconds=film.seconds)
        camera = self.cameras[camera or film.camera or ("Gate" if direction != "inside" else WATCHED_BY[from_zone])]
        state = state or ("matched" if matched else "not_needed")
        m = str(uuid.uuid4())
        with self.worker.tx() as tx:
            tx.insert("movement", {"id": m, "started_at": at, "ended_at": end, "direction": direction, "from_zone_id": self.zones[from_zone], "to_zone_id": self.zones[to_zone], "cartons": cartons, "score": score, "verdict": verdict,
                                   "model_id": self.pool.model_id, "match_state": state, "match_type": matched and matched[0], "match_id": matched and matched[1], "created_at": end + 6 * S}, "id")
            proof = self.pool.proof(tx, film, m, camera, at, clip=(self.today - at.date()).days <= 6)
            tx.insert("movement_view", {"movement_id": m, "camera_id": camera, "started_at": at, "ended_at": end, "score": score, "track": film.track, "features": features, "created_at": end + 6 * S, **proof}, "id")
            tx.call("event_from_machine", "camera", "movement_seen", "movement", m, {"direction": direction, "score": round(score, 3), "from": self.zones[from_zone], "to": self.zones[to_zone]},
                    {"camera": [camera], "zone": sorted({self.zones[from_zone], self.zones[to_zone]})})
        self.truth[m] = real
        return m

    def presence(self, day: dt.date, until: float = CLOSE) -> None:
        """Where people were, without names, for playing the day back."""
        rows = []
        for walker in range(3):
            t = OPEN + self.dice.random() * 0.4
            zone = self.dice.choice(["Receiving", "Soap corner", "Opening table"])
            while t < until - 0.05:
                stay = self.dice.expovariate(1 / 0.16) + 0.02
                camera = WATCHED_BY[zone]
                rows.append((self.cameras[camera], self.zones[zone], self.at(day, t), self.at(day, min(until, t + stay)), 1 + (walker == 0 and self.dice.random() < 0.2)))
                t += stay + 0.01
                zone = self.dice.choice([z for z in ZONES if z != zone])
        with self.worker.tx() as tx:
            for r in rows:
                tx.run("insert into wi.presence (camera_id, zone_id, from_at, to_at, people) values (%s, %s, %s, %s, %s)", r)

    def look_around(self, day: dt.date, hour: float, ask_one: bool = False) -> None:
        """When nobody is in view the cameras count the cartons they can see."""
        at = self.at(day, hour)
        have = {str(r["home_zone_id"]): r["n"] for r in self.app.all("select home_zone_id, sum(bulk_cartons + labelled_cartons)::int as n from wi.stock where home_zone_id is not null group by 1")}
        sees = {"Back wall": ("Back wall", "Wall side"), "Tea side": ("Tea side", "Soap corner"), "Middle heap": ("Middle heap",), "Opening table": ("Door side",)}
        with self.step(at, S), self.worker.tx() as tx:
            for camera, places in sees.items():
                for z in places:
                    tx.insert("visible_count", {"camera_id": self.cameras[camera], "zone_id": self.zones[z], "at": at, "cartons": round(have.get(self.zones[z], 0) * self.dice.uniform(0.58, 0.7))}, "camera_id")
            for x in (y for y in self.pool.stills if y.camera in sees):
                row = tx.insert("frame", {"camera_id": self.cameras[x.camera], "at": at, "path": f"demo/{x.name}.jpg", "width": x.width, "height": x.height, "boxes": x.boxes, "features": x.features.tobytes(), "created_at": at}, "id")
                if ask_one and ask.about_frame(tx, row["id"], at):
                    ask_one = False

    # --- small things of the day ----------------------------------------------------------------------------------------------------

    def open_some(self, day: dt.date, hour: float) -> None:
        hand = self.phones[self.dice.choice(["Bilal", "Naveed"])]
        rows = self.app.all("select code, pack_size, product_name from wi.carton_now where state = 'sealed' order by random() limit 1")
        with self.step(self.at(day, hour), 6 * M):
            for r in rows:
                hand.do("carton_move_to", code=r["code"], zone=self.zones["Opening table"])
                hand.do("carton_open", code=r["code"])
                hand.do("carton_take", code=r["code"], pieces=self.dice.randint(1, max(1, r["pack_size"] // 3)))
        self.seen(self.at(day, hour) - 40 * S, "inside", self.dice.choice(["Soap corner", "Wall side", "Tea side"]), "Opening table")

    def count(self, day: dt.date, hour: float, wrong: int = 0, decide: bool = True) -> None:
        hand, owner = self.phones["Naveed"], self.phones["Kamran"]
        with self.step(self.at(day, OPEN + 0.05), 5 * S), self.worker.tx() as tx:
            keys = matching.plan_counts(tx, 1, dice=random.Random(self.dice.random()))
        for key in keys:
            row = self.admin.one("select n.*, wi.may('owner', 'stock.count') as ok from wi.stock_count n where id = %s", (key,))
            assert row
            have = self.admin.value("""select coalesce((select pieces from wi.balance b where b.product_id = %s and b.account = %s and b.carton_id is not distinct from %s and (%s::int is null or b.pack_size = %s)), 0)""",
                                    (row["product_id"], row["account"], row["carton_id"], row["pack_size"], row["pack_size"]))
            off = wrong * (row["pack_size"] if row["account"] == "bulk" else 1)  # whole cartons are counted as such
            if have <= abs(off):
                off = 0
            with self.step(self.at(day, hour), 60 * S):
                hand.do("count_enter", count=str(key), pieces=have + off)
            if off and decide:
                with self.step(self.at(day, hour + 0.7), 5 * S):
                    owner.do("count_decide", count=str(key), approve=True, note="Counted again together")

    def pay(self, day: dt.date, hour: float) -> None:
        owner = self.phones["Kamran"]
        due = self.app.all("select id, supplier_id, total_paisa - paid_paisa as left from wi.invoice_status where state = 'confirmed' and total_paisa > paid_paisa order by invoice_date limit 1")
        for r in due:
            with self.step(self.at(day, hour), 5 * S):
                owner.do("payment_record", supplier=str(r["supplier_id"]), amount=int(r["left"]) if self.dice.random() < 0.6 else max(100, int(r["left"]) // 200_000 * 100_000), invoice=str(r["id"]), paid_on=str(day), method=self.dice.choice(["cash", "bank", "cheque", "easypaisa"]))

    def answers(self, day: dt.date, hour: float, most: int, leave: int = 0) -> None:
        """In the evening the owner says yes or no to what the system was unsure about."""
        now = self.at(day, hour)
        with self.step(now - 30 * M, 5 * S), self.worker.tx() as tx:
            ask.tidy(tx, now)
            ask.plan(tx, now, dice=random.Random(self.dice.random()))
        rows = self.app.all("select id, subject_id from wi.question where answer is null and withdrawn_at is null and kind = 'is_movement' order by priority desc, created_at limit %s", (most + leave,))
        with self.step(now, M * 0.12 * max(1, len(rows))):
            for r in rows[: max(0, len(rows) - leave)]:
                self.phones["Kamran"].do("question_answer", question=str(r["id"]), answer="yes" if self.truth.get(str(r["subject_id"]), True) else "no")
        with self.step(now + 8 * M, 20 * S):
            self.learner.check(now + 8 * M)
        self.pool.refresh(self.worker, self.s)

    def settle(self, day: dt.date, hour: float) -> None:
        """What was open since yesterday gets its answer."""
        usual = {"delivery_difference": "supplier_will_send", "gate_difference": "record_is_right", "opening_without_record": "not_opened"}
        for r in self.app.all("select id, kind from wi.\"case\" where state = 'open' and opened_at < %s", (self.at(day, 0),)):
            if r["kind"] in usual:
                with self.step(self.at(day, hour + self.dice.random() * 0.2), 5 * S):
                    self.phones["Kamran"].do("case_close", case=str(r["id"]), outcome=usual[r["kind"]])

    def labels_read(self, day: dt.date, hour: float, codes: Sequence[str], camera: str, zone: str, share: float) -> None:
        """Cameras read some labels: those near enough and turned towards them."""
        at = self.at(day, hour)
        rows = self.app.all("select id, tag from wi.carton where code = any(%s) and state in ('sealed', 'open', 'arriving')", (list(codes),))
        with self.worker.tx() as tx:
            for r in rows:
                if self.dice.random() < share:
                    when = at + M * self.dice.random() * 6
                    tx.insert("tag_sighting", {"camera_id": self.cameras[camera], "at": when, "family": "tagStandard41h12", "tag": r["tag"], "zone_id": self.zones[zone], "carton_id": r["id"], "margin": 55 + self.dice.random() * 60}, "id")
                    tx.call("carton_seen", r["id"], self.cameras[camera], self.zones[zone], when)

    def shifts(self, day: dt.date, on: bool, hour: float) -> None:
        for name in ("Sajid", "Bilal", "Naveed", "Imran"):
            if on and name == "Imran" and day.weekday() == 2:
                continue
            if on or self.admin.value("select exists (select 1 from wi.shift where person_id = %s and ended_at is null)", (self.people[name],)):
                with self.step(self.at(day, hour + self.dice.random() * 0.25), S):
                    self.phones[name].do("shift_set", person=self.people[name], on=on)


# --- the month ----------------------------------------------------------------------------------------------------------------

SHIFT = """
create schema if not exists wi_demo;
create or replace function wi_demo.shift(a timestamptz, b timestamptz, x timestamptz, y timestamptz) returns void language plpgsql as $$
declare t record; k float := extract(epoch from y - x) / greatest(extract(epoch from b - a), 0.000001); written text;
begin
  -- Only here, on an invented warehouse: the triggers that protect real records are off for this one step.
  perform set_config('session_replication_role', 'replica', true);
  for t in select c.table_name, array_agg(c.column_name::text) as cols from information_schema.columns c join information_schema.tables v using (table_schema, table_name)
            where c.table_schema = 'wi' and v.table_type = 'BASE TABLE' and c.data_type = 'timestamp with time zone' and c.table_name not in ('migration', 'session') group by c.table_name loop
    -- A row belongs to this step when one of its times lies in it. Its later times (an approval that is
    -- valid until tomorrow) move along.
    written := (select string_agg(format('%I between $1 and $2', c), ' or ') from unnest(t.cols) c);
    execute format('update wi.%I set %s where %s', t.table_name,
      (select string_agg(format('%1$I = case when %1$I between $1 and $2 then $3 + (%1$I - $1) * $5 when %1$I > $2 then %1$I - ($2 - $4) else %1$I end', c), ', ') from unnest(t.cols) c), written) using a, b, x, y, k;
  end loop;
  perform set_config('session_replication_role', 'origin', true);
end $$;
create or replace function wi_demo.seal_again() returns void language plpgsql as $$
declare e wi.event; last bytea;
begin
  perform set_config('session_replication_role', 'replica', true);
  -- The camera writes a movement down a few seconds after it ended; and the book is in the order of time.
  update wi.event v set at = m.created_at from wi.movement m where v.kind = 'movement_seen' and v.subject_id = m.id;
  create temporary table place on commit drop as select id as old, row_number() over (order by at, id) as new from wi.event;
  update wi.event_link l set event_id = -p.new from place p where p.old = l.event_id;
  update wi.event_link set event_id = -event_id;
  update wi.event v set id = -p.new from place p where p.old = v.id;
  update wi.event set id = -id;
  for e in select * from wi.event order by id loop
    e.prev_hash := last;
    e.hash := wi.event_digest(e);
    update wi.event set prev_hash = e.prev_hash, hash = e.hash where id = e.id;
    last := e.hash;
  end loop;
  perform set_config('session_replication_role', 'origin', true);
end $$;
"""


def afternoon_zone(now: dt.datetime) -> str:
    """A time zone in which it is about three in the afternoon now, so that the demo always opens on a busy day."""
    ahead = 15 - now.astimezone(dt.UTC).hour
    ahead = ahead - 24 if ahead > 14 else ahead
    return f"Etc/GMT{-ahead:+d}" if ahead else "Etc/GMT"


def build(admin: Database, app: Database, worker: Database, s: Settings, phone: Callable[[str], Any], days: int = 30, seed: int = 5, site: str = "Demo Godown", tell: Callable[[str], None] = log.info) -> World:
    """Fills an empty, prepared database. `phone(token)` gives a pretend phone that talks to the web server."""
    now = dt.datetime.now(dt.UTC)
    admin.run(SHIFT)
    began = admin.value("select clock_timestamp()")
    owner = str(app.call("setup", site, "Kamran", PINS["Kamran"], "+923001112233", "en"))
    zone = afternoon_zone(now)
    admin.run("update wi.site set timezone = %s, work_start = '09:00', work_end = '19:00', work_days = '{1,2,3,4,5,6,7}'", (zone,))
    w = World(admin, app, worker, s, {}, Pool.load(s), seed)
    w.site = admin.one("select * from wi.site") or {}
    w.people["Kamran"] = owner
    today = w.today = local(now, w.site).date()
    start = today - dt.timedelta(days=days)

    def enter(name: str) -> None:
        token = secrets.token_urlsafe(32)
        assert app.call("sign_in", w.people[name], PINS[name], token, "Chrome on Android", 90)["ok"]
        w.phones[name] = phone(token)

    admin.run("select wi_demo.shift(%s, clock_timestamp(), %s, %s)", (began, w.at(start, 6.9), w.at(start, 6.92)))
    with w.step(w.at(start, 7), 20 * M):
        enter("Kamran")
        w.pool.register(admin, s)
        w.furnish()
    with w.step(w.at(start, 7.5), 70 * M):
        for name in ("Sajid", "Bilal", "Naveed", "Imran"):
            enter(name)
        w.first_stock()
    dice = w.dice
    by_supplier = {i: [g for g in GOODS if g.supplier == i] for i in range(len(SUPPLIERS))}
    scarce = ("Cream Biscuits Family Pack", "Almond Hair Oil 100ml")  # their suppliers have had none lately: they run low
    for n in range(days):
        day = start + dt.timedelta(days=n)
        w.shifts(day, True, OPEN - 0.1)
        w.presence(day)
        if n % 2 == 0:
            supplier = (n // 2) % len(SUPPLIERS)
            order = [(g, max(2, round(g.weekly * dice.uniform(1.3, 1.7)))) for g in by_supplier[supplier] if g.name not in scarce or n < days - 20]
            w.delivery(day, 10.2 + dice.random(), supplier, order, short=2 if n == 8 else 0, broken=3 if n == 14 else 0)
        for k in range(dice.choice([1, 2, 2, 3])):
            order = [(g, max(1, round(g.weekly / 6.5 * dice.uniform(0.5, 1.5)))) for g in dice.sample(GOODS, dice.randint(2, 5))]
            w.dispatch(day, 11.8 + k * 2.1 + dice.random() * 0.6, dice.randrange(len(CUSTOMERS)), order)
        if n % 3 == 1:
            w.open_some(day, 13 + dice.random())
        if n % 2 == 1:
            w.count(day, 17.1, wrong=-1 if n == 11 else 0)
        if n % 4 == 3:
            w.pay(day, 16.3)
        w.look_around(day, 19.2)
        w.answers(day, 19.6, 15, leave=4 if n == days - 1 else 0)
        w.settle(day, 20.1)
        w.shifts(day, False, CLOSE)
        if n % 5 == 4:
            tell(f"{n + 1} of {days} days")
    _today(w, today, now)
    w.pool.films_for_wanted(worker, w.dice)
    # Everything was compared on the way. Jobs left over would do it again with the clock of now.
    admin.run("delete from wi.job")
    admin.run("select wi_demo.seal_again()")
    admin.run("drop schema wi_demo cascade")
    admin.run("analyze")
    return w


def _today(w: World, today: dt.date, now: dt.datetime) -> None:
    """The day the visitor sees: something is finished, something is going on, and a few things need a yes or no."""
    hour = lambda h: w.at(today, h)  # noqa: E731
    w.shifts(today, True, OPEN - 0.1)
    w.presence(today, local(now, w.site).hour + local(now, w.site).minute / 60)
    g = {x.name.split()[0]: x for x in GOODS}
    # Before opening: somebody was here, and a camera was covered for a while.
    with w.step(hour(6.3), S), w.worker.tx() as tx:
        tx.run("insert into wi.presence (camera_id, zone_id, from_at, to_at, people, after_hours) values (%s, %s, %s, %s, 1, true)", (w.cameras["Middle heap"], w.zones["Middle heap"], hour(6.21), hour(6.26)))
        matching.match_presence(tx, hour(6.3))
    w.worker.run("insert into wi.camera_gap (camera_id, status, from_at, to_at) values (%s, 'covered', %s, %s)", (w.cameras["Tea side"], hour(8.4), hour(9.05)))
    w.delivery(today, 10.1, 0, [(g["Gulab"], 40), (g["Lemon"], 24), (g["Mint"], 12)], short=2, photo=True)
    w.dispatch(today, 11.6, 0, [(g["Gulab"], 6), (g["Cooking"], 4), (g["Cream"], 8)])
    # Two trips through the gate that no dispatch explains.
    stray = [w.seen(hour(12.31) + i * 50 * S, "out", "Wall side", "Gate", real=True, state="open") for i in range(2)]
    with w.step(hour(12.75), 5 * S), w.worker.tx() as tx:
        for m in stray:
            matching.match_movement(tx, m, hour(12.75))
            ask.about_movement(tx, m, hour(12.75))
    w.open_some(today, 12.9)
    w.delivery(today, 13.6, 2, [(g["Black"], 30), (g["Instant"], 36)], stop="counted")
    w.dispatch(today, 14.4, 3, [(g["Tomato"], 5), (g["Washing"], 7), (g["Mango"], 12)], stop="loading")
    w.dispatch(today, 15.2, 4, [(g["Baby"], 4), (g["Herbal"], 6)], stop="draft")
    w.delivery(today, 14.9, 4, [(g["Tissue"], 10), (g["Mosquito"], 8)], stop="bill", mistake=1000, photo=True)
    w.count(today, 12.2, wrong=-2, decide=False)
    w.look_around(today, 14.2, ask_one=True)
    for i in range(5):
        w.seen(hour(13 + i * 0.23), "inside", w.dice.choice(["Soap corner", "Tea side"]), w.dice.choice(["Dispatch", "Opening table"]))
    with w.step(hour(14.6), 5 * S), w.worker.tx() as tx:
        ask.plan(tx, hour(14.6), dice=random.Random(3))


def tokens(app: Database) -> dict[str, str]:
    """New sign-ins for the people of an existing demo."""
    out = {}
    for r in app.all("select id, name from wi.person where active"):
        if r["name"] in PINS:
            token = secrets.token_urlsafe(32)
            if app.call("sign_in", r["id"], PINS[r["name"]], token, "Demo", 7)["ok"]:
                out[r["name"]] = token
    return out


def folder_of(given: Path | None) -> Path:
    return (given or Path.home() / ".cache" / "warehouse-intelligence-demo").resolve()
