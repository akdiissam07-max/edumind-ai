"""Anonymous, library-independent observations from timestamped object detections."""
from dataclasses import dataclass
from math import isfinite

Box = tuple[float, float, float, float]
LABELS = frozenset({"person", "phone", "laptop", "book", "backpack"})


def _check_box(box: Box) -> None:
    if len(box) != 4 or not all(isfinite(value) for value in box):
        raise ValueError("A box must contain four finite coordinates")
    left, top, right, bottom = box
    if not (0 <= left < right <= 1 and 0 <= top < bottom <= 1):
        raise ValueError("Box coordinates must be normalized and ordered")


def interest_region(box: Box, padding: float = .08) -> Box:
    """Return a normalized, padded region clipped to the frame."""
    _check_box(box)
    if not isfinite(padding) or not 0 <= padding <= 1:
        raise ValueError("Padding must be between zero and one")
    left, top, right, bottom = box
    dx, dy = (right - left) * padding, (bottom - top) * padding
    return max(0, left - dx), max(0, top - dy), min(1, right + dx), min(1, bottom + dy)


def _overlap(a: Box, b: Box) -> float:
    intersection = max(0, min(a[2], b[2]) - max(a[0], b[0])) * max(0, min(a[3], b[3]) - max(a[1], b[1]))
    union = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - intersection
    return intersection / union


@dataclass(frozen=True)
class Detection:
    label: str
    confidence: float
    box: Box

    def __post_init__(self):
        if self.label not in LABELS or not isfinite(self.confidence) or not 0 <= self.confidence <= 1:
            raise ValueError("Invalid object class or detector confidence")
        _check_box(self.box)


@dataclass(frozen=True)
class TrackedBox:
    track_id: int
    label: str
    confidence: float
    box: Box


@dataclass
class Observation:
    track_id: int
    label: str
    start: float
    end: float
    samples: int
    peak_confidence: float
    box: Box


class TemporalObservations:
    """Associate boxes over short gaps. Create one observation per retained track."""

    def __init__(self, *, threshold=.45, overlap=.3, max_gap=1.5, minimum_samples=2):
        if not 0 <= threshold <= 1 or not 0 < overlap <= 1 or not isfinite(max_gap) or max_gap <= 0:
            raise ValueError("Invalid temporal detector settings")
        if type(minimum_samples) is not int or minimum_samples < 1:
            raise ValueError("minimum_samples must be a positive integer")
        self.threshold = threshold
        self.overlap = overlap
        self.max_gap = max_gap
        self.minimum_samples = minimum_samples
        self._active = {}
        self._sequence = 0
        self._timestamp = None

    def update(self, timestamp, detections):
        if not isfinite(timestamp) or timestamp < 0 or (self._timestamp is not None and timestamp <= self._timestamp):
            raise ValueError("Timestamps must be finite, nonnegative and strictly increasing")
        if len(detections) > 64:
            raise ValueError("A frame may contain at most 64 detections")
        self._timestamp = timestamp
        expired = [key for key, track in self._active.items() if timestamp - track.end > self.max_gap]
        ended = self._close(expired)
        available = set(self._active)
        visible = []
        for detection in sorted(detections, key=lambda item: -item.confidence):
            if detection.confidence < self.threshold:
                continue
            candidates = ((key, _overlap(detection.box, self._active[key].box))
                          for key in available if self._active[key].label == detection.label)
            key, overlap = max(candidates, key=lambda pair: (pair[1], -pair[0]), default=(0, 0))
            if overlap >= self.overlap:
                track = self._active[key]
                available.remove(key)
                track.end = timestamp
                track.samples += 1
                track.box = detection.box
                track.peak_confidence = max(track.peak_confidence, detection.confidence)
            else:
                self._sequence += 1
                key = self._sequence
                self._active[key] = Observation(key, detection.label, timestamp, timestamp, 1,
                                                detection.confidence, detection.box)
            visible.append(TrackedBox(key, detection.label, detection.confidence, detection.box))
        return tuple(visible), ended

    def _close(self, keys):
        tracks = [self._active.pop(key) for key in keys]
        return tuple(track for track in tracks if track.samples >= self.minimum_samples)

    def finish(self):
        return self._close(tuple(self._active))
