"""Evaluate NanoDet on two held-out Objectron files using their published 2D projections."""
import argparse
from collections import Counter
from hashlib import sha256
import json
from math import ceil
from pathlib import Path
from statistics import median
from struct import unpack
from time import perf_counter, process_time

import cv2

from cv_observations import _overlap
from cv_video import OrtNanoDet


# Media and annotation files are distributed separately under Objectron's C-UDA.
SAMPLES = {
    "book": ("book/batch-32/0", "ffadc2a8a493eab465a7850c7df914609472874244af8733d51342b2841c1cb9",
             "f43fb6e248c984d10d47559b014494dd6a3efab5be3d0711dfded4a68512160b"),
    "laptop": ("laptop/batch-0/6", "3dab0d9246601211e32017d1edbf431cfe8978969436dd598a7e44a503fb207a",
               "831e1b7b5f6db1407a2e9dc66d20dd7a3049f4e573c13e50c950a429c365f15d"),
}


def verified(path, digest):
    data = path.read_bytes()
    if sha256(data).hexdigest() != digest:
        raise ValueError(f"Unexpected Objectron artifact: {path.name}")
    return data


def varint(data, offset):
    value = 0
    for shift in range(0, 70, 7):
        byte = data[offset]
        offset += 1
        value |= (byte & 127) << shift
        if not byte & 128:
            return value, offset
    raise ValueError("Invalid protobuf varint")


def fields(data):
    """Read the protobuf wire fields used by annotation_data.proto."""
    offset = 0
    while offset < len(data):
        tag, offset = varint(data, offset)
        wire = tag & 7
        if wire == 0:
            value, offset = varint(data, offset)
        else:
            if wire == 2:
                size, offset = varint(data, offset)
            elif wire in (1, 5):
                size = 8 if wire == 1 else 4
            else:
                raise ValueError("Unsupported protobuf field type")
            end = offset + size
            if end > len(data):
                raise ValueError("Incomplete Objectron annotation")
            value = data[offset:end]
            offset = end
        yield tag >> 3, value


def boxes_for_frame(frame):
    boxes = []
    for number, annotation in fields(frame):
        if number != 2:
            continue
        points = []
        for field, keypoint in fields(annotation):
            if field == 2:
                point = dict(fields(keypoint)).get(3, b"")
                components = dict(fields(point))
                points.append(tuple(unpack("<f", components.get(axis, bytes(4)))[0] for axis in (1, 2)))
        if len(points) != 9:
            raise ValueError("Expected a center and eight corner projections")
        xs, ys = zip(*points[1:])
        box = (max(0, min(xs)), max(0, min(ys)), min(1, max(xs)), min(1, max(ys)))
        if box[0] < box[2] and box[1] < box[3]:
            boxes.append(box)
    return boxes


def match(predictions, expected):
    unmatched = list(expected)
    counts = Counter()
    for item in sorted(predictions, key=lambda detection: detection.confidence, reverse=True):
        overlaps = [_overlap(item.box, truth) for truth in unmatched]
        if overlaps and max(overlaps) >= .5:
            unmatched.pop(overlaps.index(max(overlaps)))
            counts["tp"] += 1
        else:
            counts["fp"] += 1
    counts["fn"] += len(unmatched)
    return counts


def evaluate(folder, label, sample, detector):
    sample_id, video_hash, annotations_hash = sample
    video = folder / f"{label}-video.MOV"
    verified(video, video_hash)
    annotations = verified(folder / f"{label}-annotations.pbdata", annotations_hash)
    # The official viewer aligns the decoded video frame ordinal to frame_annotations[n].
    reference = [annotation for field, annotation in fields(annotations) if field == 2]
    capture = cv2.VideoCapture(str(video))
    target = int(capture.get(cv2.CAP_PROP_FRAME_COUNT))
    if not capture.isOpened() or target != len(reference):
        capture.release()
        raise ValueError(f"Video/annotation length mismatch: {target} vs {len(reference)}")
    durations = []
    counts = Counter()
    wall_start = perf_counter()
    cpu_start = process_time()
    try:
        for index in range(target):
            read, frame = capture.read()
            if not read:
                raise ValueError(f"Could not decode frame {index}")
            if index % 10:
                continue
            start = perf_counter()
            predictions = [item for item in detector.detect(frame) if item.label == label]
            durations.append((perf_counter() - start) * 1000)
            counts.update(match(predictions, boxes_for_frame(reference[index])))
    finally:
        capture.release()
    wall = perf_counter() - wall_start
    tp, fp, fn = [counts[key] for key in ("tp", "fp", "fn")]
    return {
        "sample": sample_id,
        "label": label,
        "decoded_frames": target,
        "evaluated_frames": len(durations),
        "tp": tp, "fp": fp, "fn": fn,
        "precision": tp / (tp + fp) if tp + fp else None,
        "recall": tp / (tp + fn) if tp + fn else None,
        "latency_median_ms": median(durations),
        "latency_p95_ms": sorted(durations)[ceil(.95 * len(durations)) - 1],
        "evaluated_frames_per_wall_second": len(durations) / wall,
        "process_cpu_seconds": process_time() - cpu_start,
        "elapsed_seconds": wall,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--folder", type=Path, required=True)
    parser.add_argument("--model", type=Path, required=True)
    parser.add_argument("--device", choices=("cpu", "cuda"), required=True)
    args = parser.parse_args()
    cv2.setNumThreads(2)
    detector = OrtNanoDet(args.model, device=args.device)
    print(json.dumps({
        "dataset": "Objectron official test subset",
        "license": "C-UDA-1.0",
        "target": detector.target,
        "model_sha256": detector.info.sha256,
        "iou": .5,
        "stride": 10,
        "results": [evaluate(args.folder, label, sample, detector) for label, sample in SAMPLES.items()],
    }, indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
