"""Makes a trained detector small enough to ship, and puts it back together for more training on site.

What ships: `model.onnx` with its large tables stored as 8-bit numbers (a quarter of the size, the
arithmetic stays the same), and `learned.npz` with only the part that training changes. The rest, the
picture encoder, is public and identical for everybody; it is fetched once, and only on computers
where the detector may learn on site."""

from __future__ import annotations

import hashlib
import json
import shutil
import urllib.request
from pathlib import Path
from typing import Any

import numpy as np

# RF-DETR Nano by Roboflow, Apache-2.0. The hash is the one of the file our detector was made from.
BASE_URL = "https://repo.roboflow.com/rfdetr/nano_coco/checkpoint_best_regular.pth"
BASE_SHA256 = "d8d6b9ee57d4d0ed2b1f305163624712a0532cb7bce0c747317984fc5457440d"
ENCODER = "backbone.0.encoder"
LARGE = 4096


def shrink(source: Path, target: Path) -> None:
    """Stores the large tables of an ONNX model as 8-bit numbers with one scale per row."""
    import onnx
    from onnx import helper, numpy_helper

    model = onnx.load(str(source))
    graph = model.graph
    users: dict[str, list[Any]] = {}
    for node in graph.node:
        for i, name in enumerate(node.input):
            users.setdefault(name, []).append((node.op_type, i))
    added, keep = [], []
    for table in graph.initializer:
        value = numpy_helper.to_array(table)
        ops = {op for op, _ in users.get(table.name, [])}
        if value.dtype != np.float32 or value.ndim < 2 or value.size < LARGE or not ops <= {"Conv", "MatMul", "Gemm"}:
            keep.append(table)
            continue
        axis = value.ndim - 1 if "MatMul" in ops else 0
        others = tuple(i for i in range(value.ndim) if i != axis)
        scale = np.maximum(np.abs(value).max(others) / 127, 1e-12).astype(np.float32)
        shape = [-1 if i == axis else 1 for i in range(value.ndim)]
        small = np.clip(np.round(value / scale.reshape(shape)), -127, 127).astype(np.int8)
        keep += [numpy_helper.from_array(small, table.name + "_8bit"), numpy_helper.from_array(scale, table.name + "_scale")]
        added.append(helper.make_node("DequantizeLinear", [table.name + "_8bit", table.name + "_scale"], [table.name], axis=axis))
    del graph.initializer[:]
    graph.initializer.extend(keep)
    nodes = [*added, *graph.node]
    del graph.node[:]
    graph.node.extend(nodes)
    onnx.checker.check_model(model)
    onnx.save(model, str(target))


def pack(trained: Path, target: Path, about: dict[str, Any]) -> None:
    """From a training result to the folder that ships."""
    import torch

    target.mkdir(parents=True, exist_ok=True)
    shrink(trained / "model.onnx", target / "model.onnx")
    shutil.copy(trained / "model.json", target / "model.json")
    weights = torch.load(trained / "weights.pth", map_location="cpu", weights_only=True)["model"]
    learned = {k: v.half().numpy() if v.is_floating_point() else v.numpy() for k, v in weights.items() if ENCODER not in k}
    np.savez_compressed(target / "learned.npz", **learned)
    (target / "about.json").write_text(json.dumps(about, indent=1))


def base_file(folder: Path, url: str = BASE_URL, sha256: str = BASE_SHA256) -> Path:
    """The public starting point, fetched once and checked. A file that is not exactly right is refused."""
    file = folder / "rf-detr-nano.pth"
    if not file.exists():
        folder.mkdir(parents=True, exist_ok=True)
        part = file.with_suffix(".part")
        with urllib.request.urlopen(url, timeout=60) as answer, part.open("wb") as out:
            shutil.copyfileobj(answer, out, 1 << 20)
        with part.open("rb") as f:
            if hashlib.file_digest(f, "sha256").hexdigest() != sha256:
                part.unlink()
                raise RuntimeError("The downloaded model is not the expected one, so it was not used.")
        part.replace(file)
    return file


def put_together(shipped: Path, base: Path, out: Path) -> Path:
    """The full weights again, ready to go on learning."""
    import torch

    from .train_detector import CLASSES

    # The base file is checked by its hash, so it is exactly the published one.
    state = torch.load(base, map_location="cpu", weights_only=False)
    whole = {k: v for k, v in (state["model"] if "model" in state else state).items() if ENCODER in k}
    with np.load(shipped / "learned.npz", allow_pickle=False) as f:
        for k in f.files:
            v = torch.from_numpy(f[k])
            whole[k] = v.float() if v.is_floating_point() else v
    size = json.loads((shipped / "model.json").read_text())["size"]
    out.parent.mkdir(parents=True, exist_ok=True)
    torch.save({"model": whole, "wi_classes": list(CLASSES), "size": size}, out)
    return out
