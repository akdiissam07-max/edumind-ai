"""Measure the same NanoDet ONNX graph on CPU and CUDA with synthetic inputs."""
import argparse
from collections import Counter
import json
from math import ceil
from pathlib import Path
import statistics
from tempfile import TemporaryDirectory
from time import perf_counter

import numpy as np

from cv_video import NANODET, OrtNanoDet, _input


def measure(model, blob, rounds, target):
    detector = OrtNanoDet(model, device=target)
    for _ in range(5):
        detector.forward(blob)
    samples = []
    for _ in range(rounds):
        begin = perf_counter()
        detector.forward(blob)
        samples.append((perf_counter() - begin) * 1000)
    with TemporaryDirectory(prefix="examwatch-ort-") as folder:
        profiling = OrtNanoDet(model, device=target, profile_directory=folder)
        output = profiling.forward(blob)
        entries = json.loads(profiling.finish_profile().read_text(encoding="utf-8"))
        counts = Counter(item.get("args", {}).get("provider") for item in entries if item.get("cat") == "Node")
        counts.pop(None, None)
        del profiling
    expected = "CUDAExecutionProvider" if target == "cuda" else "CPUExecutionProvider"
    if not counts[expected]:
        raise ValueError(f"No execution evidence for {expected}")
    return {
        "target": target, "provider_nodes": dict(counts), "median_ms": statistics.median(samples),
        "p95_ms": sorted(samples)[ceil(.95 * rounds) - 1], "fps": 1000 * rounds / sum(samples),
    }, output


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model", type=Path, required=True)
    parser.add_argument("--rounds", type=int, default=30, choices=range(5, 101), metavar="5..100")
    args = parser.parse_args()
    frame = np.full((240, 320, 3), 180, dtype=np.uint8)
    frame[75:130, 120:145] = (20, 40, 70)
    blob, _ = _input(frame, NANODET.input_size)
    cpu, cpu_output = measure(args.model, blob, args.rounds, "cpu")
    try:
        gpu, gpu_output = measure(args.model, blob, args.rounds, "cuda")
    except (ValueError, RuntimeError, OSError) as error:
        print(json.dumps({"cpu": cpu, "cuda": None, "error": str(error), "rounds": args.rounds}))
        raise SystemExit(2) from error
    paired = list(zip(cpu_output, gpu_output, strict=True))
    max_delta = max(float(np.max(np.abs(a - b))) for a, b in paired)
    within_tolerance = all(np.allclose(a, b, rtol=0.01, atol=0.001) for a, b in paired)
    print(json.dumps({"cpu": cpu, "cuda": gpu, "rounds": args.rounds,
                      "within_tolerance": within_tolerance, "max_absolute_delta": max_delta}))
    if not within_tolerance:
        raise SystemExit("CPU/GPU outputs differ beyond the configured tolerance.")


if __name__ == "__main__":
    main()
