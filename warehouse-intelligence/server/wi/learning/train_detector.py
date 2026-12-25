"""Teaches the carton detector from verified pictures. Needs the optional `train` packages.

The same code made the factory model that ships with the product and re-trains it on site.
Input is a list of samples; every box in them must come from exact ground truth or from a person:

    {"image": "path.jpg", "boxes": [["carton", x0, y0, x1, y1], …], "ignore": [[x0, y0, x1, y1], …]}

with coordinates from 0 to 1. `ignore` marks areas where a missing box proves nothing (a stack
labelled as one group, say): predictions there are neither rewarded nor punished.

The picture encoder (DINOv2) stays frozen: only the detection part learns. On four processor cores
that is about four times faster and it cannot forget what the encoder already knows.
"""

from __future__ import annotations

import json
import math
import random
import time
from collections.abc import Callable, Sequence
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any

import cv2
import numpy as np

CLASSES = ("person", "carton")
COCO_PERSON = 1
Sample = dict[str, Any]


def augment(image: np.ndarray, sample: Sample, size: int, rng: random.Random) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """A random part of the picture, as a cheap camera might show it. Returns picture, boxes, classes."""
    h, w = image.shape[:2]
    boxes = np.array([b[1:5] for b in sample["boxes"]], np.float32).reshape(-1, 4) * (w, h, w, h)
    kinds = np.array([CLASSES.index(b[0]) for b in sample["boxes"]], np.int64)
    ignore = np.array(sample.get("ignore") or [], np.float32).reshape(-1, 4) * (w, h, w, h)
    if rng.random() < 0.75:
        k = rng.uniform(0.35, 1.0)
        ratio = math.exp(rng.uniform(-0.25, 0.25))
        cw, ch = min(w, int(w * k * ratio)), min(h, int(h * k / ratio))
        if len(boxes) and rng.random() < 0.7:  # keep something to learn from in the cut
            b = boxes[rng.randrange(len(boxes))]
            x0 = int(np.clip((b[0] + b[2]) / 2 - cw * rng.uniform(0.2, 0.8), 0, w - cw))
            y0 = int(np.clip((b[1] + b[3]) / 2 - ch * rng.uniform(0.2, 0.8), 0, h - ch))
        else:
            x0, y0 = rng.randint(0, w - cw), rng.randint(0, h - ch)
    else:
        x0, y0, cw, ch = 0, 0, w, h
    cut = image[y0 : y0 + ch, x0 : x0 + cw].copy()
    for a in ignore:  # grey out what must not be judged
        ax0, ay0, ax1, ay1 = (int(v) for v in (a[0] - x0, a[1] - y0, a[2] - x0, a[3] - y0))
        cut[max(0, ay0) : max(0, ay1), max(0, ax0) : max(0, ax1)] = 114
    if len(boxes):
        moved = boxes - (x0, y0, x0, y0)
        inner = np.clip(moved, 0, (cw, ch, cw, ch))
        area = lambda b: np.maximum(0, b[:, 2] - b[:, 0]) * np.maximum(0, b[:, 3] - b[:, 1])  # noqa: E731
        shown = area(inner) / np.maximum(area(moved), 1e-6)
        scale = np.array([size / cw, size / ch])
        big = ((inner[:, 2:] - inner[:, :2]) * scale).min(1) >= 5
        for b in inner[(shown < 0.35) & (shown > 0) | ~big & (shown > 0)]:  # too little to call either way
            cut[int(b[1]) : int(np.ceil(b[3])), int(b[0]) : int(np.ceil(b[2]))] = 114
        keep = (shown >= 0.35) & big
        boxes, kinds = inner[keep], kinds[keep]
    if rng.random() < 0.5:
        cut = cut[:, ::-1]
        boxes = np.stack([cw - boxes[:, 2], boxes[:, 1], cw - boxes[:, 0], boxes[:, 3]], 1) if len(boxes) else boxes
    out = cv2.resize(cut, (size, size), interpolation=cv2.INTER_AREA if cw > size else cv2.INTER_LINEAR)
    pixels = out.astype(np.float32)
    pixels = pixels * rng.uniform(0.6, 1.35) + rng.uniform(-22, 22)
    gray = pixels.mean(2, keepdims=True)
    pixels = gray + (pixels - gray) * rng.uniform(0.0 if rng.random() < 0.1 else 0.5, 1.4)  # some cameras are nearly black and white at night
    pixels *= np.array([rng.uniform(0.9, 1.1) for _ in range(3)], np.float32)
    out = np.clip(pixels, 0, 255).astype(np.uint8)
    if rng.random() < 0.3:
        out = cv2.GaussianBlur(out, (3, 3), rng.uniform(0.3, 1.1))
    if rng.random() < 0.6:
        out = cv2.imdecode(cv2.imencode(".jpg", out, [cv2.IMWRITE_JPEG_QUALITY, rng.randint(35, 85)])[1], cv2.IMREAD_COLOR)
    norm = boxes / (cw, ch, cw, ch) if len(boxes) else np.zeros((0, 4), np.float32)
    centred = np.concatenate([(norm[:, :2] + norm[:, 2:]) / 2, norm[:, 2:] - norm[:, :2]], 1).astype(np.float32)
    return out, centred, kinds


def _half_precision() -> bool:
    """16-bit numbers train 2.4 times faster, but only on processors that calculate with them directly."""
    try:
        flags = Path("/proc/cpuinfo").read_text()
    except OSError:
        return False
    return " amx_bf16" in flags or " avx512_bf16" in flags


def _full(value: Any) -> Any:
    if isinstance(value, dict):
        return {k: _full(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [_full(v) for v in value]
    return value.float() if hasattr(value, "is_floating_point") and value.is_floating_point() else value


def _build(checkpoint: str | Path, size: int):
    import torch
    from rfdetr.config import RFDETRNanoConfig, TrainConfig
    from rfdetr.models.lwdetr import build_criterion_from_config, build_model_from_config

    model_config = RFDETRNanoConfig(num_classes=len(CLASSES), resolution=size, positional_encoding_size=size // 16, pretrain_weights=None, device="cpu")
    train_config = TrainConfig(dataset_dir=".", output_dir=".")
    state = torch.load(checkpoint, map_location="cpu", weights_only=False)
    weights = state["model"] if "model" in state else state
    ours = state.get("wi_classes") == list(CLASSES)
    if not ours:  # a COCO checkpoint: start "person" from COCO's person and "carton" from its closest class, suitcase
        base = RFDETRNanoConfig(resolution=size, positional_encoding_size=size // 16, pretrain_weights=None, device="cpu")
        model = build_model_from_config(base, train_config)
        _load(model, weights, size)
        model.reorder_detection_head([COCO_PERSON, 33, 0])
    else:
        model = build_model_from_config(model_config, train_config)
        _load(model, weights, size)
    criterion, _ = build_criterion_from_config(model_config, train_config)
    return model, criterion


def _load(model, weights: dict[str, Any], size: int) -> None:
    import torch
    import torch.nn.functional as fn

    target = model.state_dict()
    for name, value in list(weights.items()):
        if "position_embeddings" in name and name in target and value.shape != target[name].shape:
            head, grid = value[:, :1], value[:, 1:]
            side, new = round(grid.shape[1] ** 0.5), round((target[name].shape[1] - 1) ** 0.5)
            grid = fn.interpolate(grid.reshape(1, side, side, -1).permute(0, 3, 1, 2), (new, new), mode="bicubic", align_corners=False)
            weights[name] = torch.cat([head, grid.permute(0, 2, 3, 1).reshape(1, new * new, -1)], 1)
    missing, unexpected = model.load_state_dict(weights, strict=False)
    missing = [m for m in missing if "num_batches" not in m and "_kp_" not in m]  # counters and key-point parts we do not use
    if missing:
        raise RuntimeError(f"The checkpoint does not fit this model: {missing[:4]} / {unexpected[:4]}")


def train(
    samples: Sequence[Sample],
    checkpoint: str | Path,
    out: str | Path,
    *,
    size: int = 384,
    steps: int = 600,
    batch: int = 8,
    rate: float = 2e-4,
    threads: int | None = None,
    seed: int = 7,
    minutes: float | None = None,
    log: Callable[[str], None] = print,
) -> dict[str, Any]:
    """Train and export. Returns what happened, with the loss curve.

    Progress is saved every few minutes, so a power cut costs minutes and not the whole night."""
    import torch
    from rfdetr.utilities.tensors import nested_tensor_from_tensor_list

    if threads:
        torch.set_num_threads(threads)
    torch.manual_seed(seed)
    rng = random.Random(seed)
    model, criterion = _build(checkpoint, size)
    encoder = [p for n, p in model.named_parameters() if "backbone.0.encoder" in n]
    for p in encoder:
        p.requires_grad_(False)
    learn = [p for p in model.parameters() if p.requires_grad]
    optimiser = torch.optim.AdamW(learn, lr=rate, weight_decay=1e-4)
    average = {n: p.detach().clone() for n, p in model.named_parameters() if p.requires_grad}
    mean, std = torch.tensor([0.485, 0.456, 0.406])[:, None, None], torch.tensor([0.229, 0.224, 0.225])[:, None, None]
    weights = [float(s.get("weight", 1)) for s in samples]
    cache: dict[str, np.ndarray] = {}

    def load(k: int) -> tuple[Any, dict[str, Any]]:
        own = random.Random(k)
        sample = own.choices(samples, weights)[0]
        path = sample["image"]
        image = cache.get(path)
        if image is None:
            image = cv2.imread(path, cv2.IMREAD_COLOR)
            if max(image.shape) > 1400:
                f = 1400 / max(image.shape)
                image = cv2.resize(image, None, fx=f, fy=f, interpolation=cv2.INTER_AREA)
            if len(cache) < 1500:
                cache[path] = image
        picture, boxes, kinds = augment(image, sample, size, own)
        tensor = torch.from_numpy(cv2.cvtColor(picture, cv2.COLOR_BGR2RGB).transpose(2, 0, 1).copy()).float().div_(255)
        target = {"boxes": torch.from_numpy(boxes), "labels": torch.from_numpy(kinds), "orig_size": torch.tensor([size, size]), "size": torch.tensor([size, size])}
        return (tensor - mean) / std, target

    model.train()
    for module in model.modules():  # the frozen part must behave as it does in use
        if isinstance(module, torch.nn.Dropout):
            module.p = 0.0
    curve: list[float] = []
    half = _half_precision()
    folder = Path(out)
    folder.mkdir(parents=True, exist_ok=True)
    unfinished = folder / "unfinished.pth"
    same = {"steps": steps, "batch": batch, "size": size, "samples": len(samples), "seed": seed}
    first, before = 0, 0.0
    if unfinished.exists():
        saved = torch.load(unfinished, map_location="cpu", weights_only=False)
        if saved["same"] == same:
            model.load_state_dict(saved["model"])
            optimiser.load_state_dict(saved["optimiser"])
            average, curve, first, before = saved["average"], saved["curve"], saved["step"], saved["seconds"]
            rng = random.Random(seed + first)
            log(f"continuing at step {first}")
    started = time.monotonic() - before
    saved_at = time.monotonic()
    done = steps
    with ThreadPoolExecutor(2) as pool:
        ahead = [pool.submit(load, rng.getrandbits(48)) for _ in range(batch * 3)]
        for step in range(first, steps):
            # With a time limit the schedule follows the clock, so a slow computer still finishes cleanly.
            spent = (time.monotonic() - started) / 60
            progress = max(step / steps, spent / minutes if minutes else 0)
            if progress >= 1:
                done = step
                break
            for group in optimiser.param_groups:
                group["lr"] = rate * min(1, (step + 1) / 40) * (0.05 + 0.95 * 0.5 * (1 + math.cos(math.pi * progress)))
            items = [ahead.pop(0).result() for _ in range(batch)]
            ahead += [pool.submit(load, rng.getrandbits(48)) for _ in range(batch)]
            targets = [t for _, t in items]
            with torch.autocast("cpu", torch.bfloat16, enabled=half):
                seen = model(nested_tensor_from_tensor_list([x for x, _ in items]), targets)
            losses = criterion(_full(seen), targets)
            loss = sum(losses[k] * criterion.weight_dict[k] for k in losses if k in criterion.weight_dict)
            optimiser.zero_grad(set_to_none=True)
            loss.backward()
            torch.nn.utils.clip_grad_norm_(learn, 0.5)
            optimiser.step()
            keep = min(0.995, (step + 1) / (step + 12))
            with torch.no_grad():
                for n, p in model.named_parameters():
                    if n in average:
                        average[n].lerp_(p, 1 - keep)
            curve.append(float(loss.detach()))
            if time.monotonic() - saved_at > 180:
                part = unfinished.with_suffix(".part")
                torch.save({"same": same, "model": model.state_dict(), "optimiser": optimiser.state_dict(), "average": average, "curve": curve, "step": step + 1, "seconds": time.monotonic() - started}, part)
                part.replace(unfinished)
                saved_at = time.monotonic()
            if step % 25 == 0 or step == steps - 1:
                log(f"step {step}/{steps} loss {np.mean(curve[-25:]):.3f} {(time.monotonic() - started) / (step + 1):.2f}s per step")
    with torch.no_grad():
        for n, p in model.named_parameters():
            if n in average:
                p.copy_(average[n])
    torch.save({"model": model.state_dict(), "wi_classes": list(CLASSES), "size": size}, folder / "weights.pth")
    export(model, folder, size)
    about = {"size": size, "classes": {c: i for i, c in enumerate(CLASSES)}}
    (folder / "model.json").write_text(json.dumps(about))
    unfinished.unlink(missing_ok=True)
    return {"steps": done, "minutes": round((time.monotonic() - started) / 60, 1), "samples": len(samples), "loss_start": float(np.mean(curve[:25])), "loss_end": float(np.mean(curve[-25:]))}


def export(model, folder: Path, size: int) -> None:
    import copy

    import torch

    ready = copy.deepcopy(model).eval()
    ready.export()
    torch.onnx.export(ready, (torch.zeros(1, 3, size, size),), str(folder / "model.onnx"), input_names=["input"], output_names=["pred_boxes", "logits"], opset_version=17, dynamo=False)
