"""Optional NanoDet inference for local, authorized video."""
import argparse
from dataclasses import asdict, dataclass
from hashlib import sha256
import json
from math import ceil, isfinite
from pathlib import Path
import statistics
import time

import cv2
import numpy as np

from cv_observations import Detection, TemporalObservations, interest_region


@dataclass(frozen=True)
class ModelInfo:
    id: str
    revision: str
    sha256: str
    size: int
    license: str
    input_size: int
    source: str


NANODET = ModelInfo(
    id="opencv-zoo-nanodet-2022nov",
    revision="48b10fa505aeb51fbd127fc60a5c660040e823b7",
    sha256="4b82da9944b88577175ee23a459dce2e26e6e4be573def65b1055dc2d9720186",
    size=3_800_954,
    license="Apache-2.0",
    input_size=416,
    source="https://github.com/opencv/opencv_zoo/tree/48b10fa505aeb51fbd127fc60a5c660040e823b7/models/object_detection_nanodet",
)
MODELS = {NANODET.id: NANODET}
COCO = {0: "person", 24: "backpack", 63: "laptop", 67: "phone", 73: "book"}
STRIDES = (8, 16, 32, 64)
MEAN_RGB = np.array([103.53, 116.28, 123.675], dtype=np.float32)
SCALE_RGB = np.array([57.375, 57.12, 58.395], dtype=np.float32)
BIN_CENTRES = np.arange(8, dtype=np.float32)


def _model_bytes(path: Path, model: ModelInfo) -> bytes:
    if not path.is_file() or path.stat().st_size != model.size:
        raise ValueError("Model file missing or has an unexpected size")
    contents = path.read_bytes()
    if sha256(contents).hexdigest() != model.sha256:
        raise ValueError("Model SHA-256 mismatch")
    return contents


def _input(frame, size):
    height, width = frame.shape[:2]
    scale = size / max(width, height)
    w, h = max(1, int(width * scale)), max(1, int(height * scale))
    x, y = (size - w) // 2, (size - h) // 2
    canvas = np.zeros((size, size, 3), dtype=np.uint8)
    resized = cv2.resize(frame, (w, h), interpolation=cv2.INTER_AREA)
    canvas[y:y+h, x:x+w] = resized[:, :, ::-1]
    normalized = (canvas.astype(np.float32) - MEAN_RGB) / SCALE_RGB
    return np.ascontiguousarray(normalized.transpose(2, 0, 1)[None]), (x, y, w, h)


class NanoDet:
    def __init__(self, path, *, device="auto", threshold=.45):
        if device not in ("auto", "cpu", "cuda") or not 0 < threshold <= 1:
            raise ValueError("Invalid detector settings")
        self.info = NANODET
        self.threshold = threshold
        self._model = _model_bytes(Path(path), self.info)
        self.fallback_reason = None
        cuda = cv2.dnn.DNN_TARGET_CUDA in cv2.dnn.getAvailableTargets(cv2.dnn.DNN_BACKEND_CUDA)
        if device == "cuda" and not cuda:
            raise ValueError("OpenCV CUDA target is unavailable")
        self.target = "cuda" if cuda and device != "cpu" else "cpu"
        if device == "auto" and not cuda:
            self.fallback_reason = "OpenCV CUDA target unavailable"
        self.allow_fallback = device == "auto"
        try:
            self._net = self._open(self.target)
        except cv2.error:
            if not self.allow_fallback or self.target != "cuda":
                raise
            self._switch_to_cpu()

    def _switch_to_cpu(self):
        self._net = self._open("cpu")
        self.target = "cpu"
        self.fallback_reason = "OpenCV CUDA initialization or inference failed"

    def _open(self, target):
        net = cv2.dnn.readNetFromONNX(np.frombuffer(self._model, dtype=np.uint8))
        backend, device = ((cv2.dnn.DNN_BACKEND_CUDA, cv2.dnn.DNN_TARGET_CUDA) if target == "cuda"
                           else (cv2.dnn.DNN_BACKEND_OPENCV, cv2.dnn.DNN_TARGET_CPU))
        net.setPreferableBackend(backend)
        net.setPreferableTarget(device)
        return net

    def detect(self, frame):
        blob, geometry = _input(frame, self.info.input_size)
        self._net.setInput(blob)
        try:
            outputs = self._net.forward(self._net.getUnconnectedOutLayersNames())
        except cv2.error:
            if not self.allow_fallback or self.target != "cuda":
                raise
            self._switch_to_cpu()
            self._net.setInput(blob)
            outputs = self._net.forward(self._net.getUnconnectedOutLayersNames())
        return self._decode(outputs, geometry)

    def _decode(self, outputs, geometry):
        tensors = {}
        sides = {self.info.input_size // stride for stride in STRIDES}
        for output in outputs:
            fields = output.shape[-1]
            if fields not in (32, 80):
                raise ValueError("Unexpected NanoDet tensor shape")
            tensor = output.reshape(-1, fields)
            key = (len(tensor), fields)
            if key in tensors or key[0] not in {side * side for side in sides}:
                raise ValueError("Unexpected NanoDet scale")
            tensors[key] = tensor
        required_counts = {(self.info.input_size // stride) ** 2 for stride in STRIDES[:3]}
        counts = {count for count, _ in tensors}
        if not required_counts.issubset(counts) or len(tensors) != 2 * len(counts):
            raise ValueError("Incomplete NanoDet tensor pairs")
        x, y, width, height = geometry
        groups = {label: [] for label in COCO.values()}
        for stride in STRIDES:
            side = self.info.input_size // stride
            count = side * side
            if count not in counts:
                continue
            scores = tensors[count, 80]
            logits = tensors[count, 32].reshape(-1, 4, 8)
            classes = scores.argmax(axis=1)
            indices = np.flatnonzero(np.isin(classes, list(COCO)) & (scores.max(axis=1) >= self.threshold))
            if not len(indices):
                continue
            selected = logits[indices]
            distribution = np.exp(selected - selected.max(axis=2, keepdims=True))
            distances = (distribution @ BIN_CENTRES) / distribution.sum(axis=2) * stride
            centres_x = (indices % side) * stride + (stride - 1) / 2
            centres_y = (indices // side) * stride + (stride - 1) / 2
            for row, index in enumerate(indices):
                left, top, right, bottom = distances[row]
                cx, cy = centres_x[row], centres_y[row]
                coords = np.clip([(cx - left - x) / width, (cy - top - y) / height,
                                  (cx + right - x) / width, (cy + bottom - y) / height], 0, 1)
                l, t, r, b = (float(value) for value in coords)
                if l < r and t < b:
                    label_id = int(classes[index])
                    groups[COCO[label_id]].append(((l, t, r, b), float(scores[index, label_id])))
        candidates = []
        for label, boxes in groups.items():
            if not boxes:
                continue
            rects = [(l, t, r-l, b-t) for (l, t, r, b), _ in boxes]
            keep = cv2.dnn.NMSBoxes(rects, [score for _, score in boxes], self.threshold, .6, top_k=64)
            for index in np.asarray(keep).reshape(-1):
                box, confidence = boxes[index]
                candidates.append(Detection(label, confidence, box))
        return sorted(candidates, key=lambda detection: -detection.confidence)[:64]


class OrtNanoDet(NanoDet):
    """An optional ONNX Runtime execution backend for the same detector."""

    def __init__(self, path, *, device="auto", threshold=.45, profile_directory=None):
        if device not in ("auto", "cpu", "cuda") or not 0 < threshold <= 1:
            raise ValueError("Invalid detector settings")
        try:
            import onnxruntime as ort
        except ImportError as error:
            raise ValueError("ONNX Runtime is missing in this Python environment") from error
        self.info = NANODET
        self.threshold = threshold
        self._model = _model_bytes(Path(path), self.info)
        self._ort = ort
        self._profile_directory = profile_directory
        self.allow_fallback = device == "auto"
        self.fallback_reason = None
        if device != "cpu":
            try:
                ort.preload_dlls(directory="")
                if "CUDAExecutionProvider" not in ort.get_available_providers():
                    raise ValueError("ONNX Runtime CUDA provider is unavailable")
                self._open_ort("cuda")
                return
            except (ValueError, RuntimeError, OSError) as error:
                if not self.allow_fallback:
                    raise ValueError("ONNX Runtime CUDA initialization failed") from error
                self.fallback_reason = "ONNX Runtime CUDA provider could not be initialized"
        self._open_ort("cpu")

    def _open_ort(self, target):
        options = self._ort.SessionOptions()
        options.intra_op_num_threads = 2
        options.inter_op_num_threads = 1
        options.log_severity_level = 3
        if self._profile_directory is not None:
            options.enable_profiling = True
            options.profile_file_prefix = str(Path(self._profile_directory) / "onnx_profile")
        expected = "CUDAExecutionProvider" if target == "cuda" else "CPUExecutionProvider"
        providers = ["CPUExecutionProvider"]
        if target == "cuda":
            providers.insert(0, (expected, {"use_tf32": "0", "gpu_mem_limit": str(1024 ** 3)}))
        session = self._ort.InferenceSession(self._model, sess_options=options, providers=providers)
        session.disable_fallback()
        if session.get_providers()[0] != expected:
            raise ValueError("ONNX Runtime did not activate the requested provider")
        inputs = session.get_inputs()
        if len(inputs) != 1 or inputs[0].shape != [1, 3, self.info.input_size, self.info.input_size]:
            raise ValueError("Unexpected NanoDet input shape")
        self.target = target
        self._session = session
        self._input_name = inputs[0].name

    def forward(self, blob):
        return self._session.run(None, {self._input_name: blob})

    def detect(self, frame):
        blob, geometry = _input(frame, self.info.input_size)
        try:
            outputs = self.forward(blob)
        except self._ort.capi.onnxruntime_pybind11_state.EPFail:
            if not self.allow_fallback or self.target != "cuda":
                raise
            self._open_ort("cpu")
            self.fallback_reason = "ONNX Runtime CUDA inference failed"
            outputs = self.forward(blob)
        return self._decode(outputs, geometry)

    def finish_profile(self):
        if self._profile_directory is None:
            raise ValueError("Profiling was not enabled")
        return Path(self._session.end_profiling())


def analyze(path: Path, detector: NanoDet, sample_s: float, max_frames: int):
    path = path.resolve()
    if path.suffix.lower() not in {".avi", ".mp4", ".mkv", ".mov", ".webm"} or not path.is_file():
        raise ValueError("Choose a supported local video file")
    if path.stat().st_size > 256 * 1024 * 1024 or not .2 <= sample_s <= 5 or not 1 <= max_frames <= 300:
        raise ValueError("Video or sampling exceeds the local limits")
    capture = cv2.VideoCapture(str(path))
    started = time.perf_counter()
    intervals, evidence, times = [], [], []
    read = 0
    try:
        fps = capture.get(cv2.CAP_PROP_FPS)
        if not capture.isOpened() or not isfinite(fps) or not 1 <= fps <= 240:
            raise ValueError("Video could not be decoded or has an invalid frame rate")
        dimensions = capture.get(cv2.CAP_PROP_FRAME_WIDTH) * capture.get(cv2.CAP_PROP_FRAME_HEIGHT)
        if dimensions > 8_300_000:
            raise ValueError("Video frame exceeds the 8.3 MP limit")
        step = max(1, round(fps * sample_s))
        track = TemporalObservations(threshold=detector.threshold, max_gap=1.5 * step / fps)
        while len(times) < max_frames and read < min(28_800, ceil(120 * fps)):
            ok, frame = capture.read()
            if not ok:
                break
            index = read
            read += 1
            if index % step:
                continue
            if frame.shape[0] * frame.shape[1] > 8_300_000:
                raise ValueError("Decoded video frame exceeds the 8.3 MP limit")
            begin = time.perf_counter()
            visible, events = track.update(index / fps, detector.detect(frame))
            times.append((time.perf_counter() - begin) * 1000)
            intervals.extend(events)
            evidence.append({"time": index / fps, "boxes": [
                {**asdict(box), "region": interest_region(box.box) if box.label == "person" else box.box}
                for box in visible
            ]})
    finally:
        capture.release()
    if not times:
        raise ValueError("Video did not yield any frames")
    intervals.extend(track.finish())
    elapsed = time.perf_counter() - started
    p95 = sorted(times)[ceil(.95 * len(times)) - 1]
    return {
        "schema_version": 1, "source": "cv_experimental",
        "model": asdict(detector.info), "configured_target": detector.target,
        "fallback_reason": detector.fallback_reason, "decoded_frames": read, "sample_count": len(times),
        "median_ms": statistics.median(times), "p95_ms": p95, "sample_fps": len(times) / elapsed,
        "frames": evidence, "observations": [asdict(item) for item in intervals],
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("video", type=Path)
    parser.add_argument("--model", type=Path, required=True)
    parser.add_argument("--device", choices=("auto", "cpu", "cuda"), default="auto")
    parser.add_argument("--runtime", choices=("opencv", "onnxruntime"), default="opencv")
    parser.add_argument("--threshold", type=float, default=.45)
    parser.add_argument("--sample-seconds", type=float, default=.5)
    parser.add_argument("--max-frames", type=int, default=180)
    args = parser.parse_args()
    cv2.setNumThreads(2)
    try:
        detector_class = OrtNanoDet if args.runtime == "onnxruntime" else NanoDet
        detector = detector_class(args.model, device=args.device, threshold=args.threshold)
        report = analyze(args.video, detector, args.sample_seconds, args.max_frames)
        report["runtime"] = args.runtime
    except (ValueError, OSError, RuntimeError, cv2.error) as error:
        parser.exit(2, f"Analysis unavailable: {error}\n")
    print(json.dumps(report, ensure_ascii=False, allow_nan=False))


if __name__ == "__main__":
    main()
