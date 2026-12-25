"""Runs ONNX models on whatever this computer has. OpenVINO is much faster on Intel processors;
ONNX Runtime works everywhere. `wi bench` measures both on the real machine and stores the choice."""

from __future__ import annotations

import os
import queue
from pathlib import Path

import numpy as np


class Engine:
    """`streams` calls may run at the same time from different threads, each on `threads` cores."""

    def __init__(self, path: str | Path, shape: tuple[int, ...] | None = None, threads: int = 2, backend: str | None = None, device: str = "CPU", streams: int = 1):
        self.path, self.threads = str(path), threads
        self.backend = backend or os.environ.get("WI_BACKEND") or "openvino"
        if self.backend == "openvino":
            import openvino as ov

            core = ov.Core()
            model = core.read_model(self.path)
            if shape:
                model.reshape({model.inputs[0]: list(shape)})
            settings: dict[str, object] = {"PERFORMANCE_HINT": "LATENCY"}
            if device == "CPU":
                # Pinning makes several processes fight over the same cores: measured 3x slower.
                settings |= {"INFERENCE_NUM_THREADS": threads * streams, "NUM_STREAMS": streams, "ENABLE_CPU_PINNING": False}
            elif cache := os.environ.get("WI_CACHE"):
                settings["CACHE_DIR"] = cache  # a graphics unit needs half a minute to prepare a model, but only once
            self._model = core.compile_model(model, device, settings)
            self._requests: queue.LifoQueue = queue.LifoQueue()
            for _ in range(streams):
                self._requests.put(self._model.create_infer_request())
            self.outputs = [next(iter(o.names), str(i)) for i, o in enumerate(self._model.outputs)]
        elif self.backend == "onnxruntime":
            import onnxruntime as ort

            options = ort.SessionOptions()
            options.intra_op_num_threads = threads
            options.log_severity_level = 3
            self._session = ort.InferenceSession(self.path, options, providers=["CPUExecutionProvider"])
            self._input = self._session.get_inputs()[0].name
            self.outputs = [o.name for o in self._session.get_outputs()]
        else:
            raise ValueError(f"Unknown backend {self.backend!r}")

    def __call__(self, batch: np.ndarray) -> dict[str, np.ndarray]:
        if self.backend == "openvino":
            request = self._requests.get()
            try:
                request.infer({0: batch})
                return {name: np.array(request.get_output_tensor(i).data) for i, name in enumerate(self.outputs)}
            finally:
                self._requests.put(request)
        return dict(zip(self.outputs, self._session.run(None, {self._input: batch}), strict=True))
