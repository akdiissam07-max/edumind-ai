"""Bounded PNG analysis worker for ExamWatch's local Computer Vision bridge."""
import base64
from contextlib import redirect_stdout
from dataclasses import asdict
import json
import os
from pathlib import Path
import struct
import sys
from zlib import crc32

from cv_observations import TemporalObservations


PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"
PNG_PREFIX = "data:image/png;base64,"
MAX_IMAGE_BYTES = 800_000
MAX_PIXELS = 1_000_000
MAX_FRAMES = 8
MAX_REQUEST_BYTES = 8_550_000
MAX_PNG_CHUNKS = 512
IMAGE_ERROR = "Une image PNG du lot est invalide."
DETECTOR_ERROR = "Le détecteur Computer Vision est indisponible."
IMAGE_CHUNKS = {b"IHDR", b"PLTE", b"tRNS", b"IDAT", b"IEND"}
ANIMATED_CHUNKS = {b"acTL", b"fcTL", b"fdAT"}


class WorkerError(ValueError):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status


def _validated_png(uri):
    if not isinstance(uri, str) or not uri.startswith(PNG_PREFIX):
        raise WorkerError(400, IMAGE_ERROR)
    encoded = uri[len(PNG_PREFIX):]
    if len(encoded) > ((MAX_IMAGE_BYTES + 2) // 3) * 4:
        raise WorkerError(413, "Une image dépasse 800 000 octets.")
    try:
        data = base64.b64decode(encoded, validate=True)
    except ValueError:
        raise WorkerError(400, IMAGE_ERROR) from None
    if len(data) > MAX_IMAGE_BYTES:
        raise WorkerError(413, "Une image dépasse 800 000 octets.")
    if not data.startswith(PNG_SIGNATURE) or data[8:16] != b"\x00\x00\x00\rIHDR" or len(data) < 33:
        raise WorkerError(400, IMAGE_ERROR)
    width, height = struct.unpack_from(">II", data, 16)
    if not width or not height:
        raise WorkerError(400, IMAGE_ERROR)
    if width * height > MAX_PIXELS:
        raise WorkerError(413, "Une image dépasse un mégapixel.")
    return _static_png(data), (height, width)


def _static_png(data):
    # Give OpenCV the image chunks only, excluding all text and colour profiles.
    chunks = [PNG_SIGNATURE]
    offset = len(PNG_SIGNATURE)
    has_pixels = False
    for index in range(MAX_PNG_CHUNKS):
        if offset + 12 > len(data):
            break
        size, kind = struct.unpack_from(">I4s", data, offset)
        stop = offset + 12 + size
        if stop > len(data) or kind in ANIMATED_CHUNKS or (kind == b"IHDR" and index != 0):
            break
        expected = struct.unpack_from(">I", data, stop - 4)[0]
        if crc32(memoryview(data)[offset + 4:stop - 4]) != expected:
            break
        if kind in IMAGE_CHUNKS:
            chunks.append(data[offset:stop])
        elif not kind[0] & 0x20:
            break
        if kind == b"IDAT" and size:
            has_pixels = True
        if kind == b"IEND":
            if not size and has_pixels and stop == len(data):
                return b"".join(chunks)
            break
        offset = stop
    raise WorkerError(400, IMAGE_ERROR)


def _validate_request(payload):
    if not isinstance(payload, dict) or payload.keys() != {"frames"}:
        raise WorkerError(400, "Lot d’images invalide.")
    frames = payload["frames"]
    if not isinstance(frames, list) or not 1 <= len(frames) <= MAX_FRAMES:
        raise WorkerError(400, "Un lot doit contenir entre 1 et 8 images.")
    result = []
    previous = -1.0
    for frame in frames:
        if not isinstance(frame, dict) or frame.keys() != {"time", "image"}:
            raise WorkerError(400, "Trame du lot invalide.")
        raw_time = frame["time"]
        if type(raw_time) not in (float, int) or not previous < raw_time <= sys.float_info.max or raw_time < 0:
            raise WorkerError(400, "Les horodatages doivent être finis, positifs ou nuls et strictement croissants.")
        previous = float(raw_time)
        result.append((previous, *_validated_png(frame["image"])))
    return result


def _decode_frames(frames):
    try:
        import cv2
        import numpy as np
    except ImportError:
        raise WorkerError(503, DETECTOR_ERROR) from None
    for timestamp, data, dimensions in frames:
        try:
            pixels = cv2.imdecode(np.frombuffer(data, dtype=np.uint8), cv2.IMREAD_COLOR)
        except cv2.error:
            raise WorkerError(400, IMAGE_ERROR) from None
        if pixels is None or pixels.shape != (*dimensions, 3) or pixels.dtype != np.uint8:
            raise WorkerError(400, IMAGE_ERROR)
        yield timestamp, pixels


def _open_detector():
    from cv_video import NanoDet, OrtNanoDet
    import cv2

    model = os.environ.get("EXAMWATCH_CV_MODEL", "")
    runtime = os.environ.get("EXAMWATCH_CV_RUNTIME", "opencv")
    device = os.environ.get("EXAMWATCH_CV_DEVICE", "cpu")
    detectors = {"opencv": NanoDet, "onnxruntime": OrtNanoDet}
    if not Path(model).is_absolute() or runtime not in detectors or device not in {"auto", "cpu", "cuda"}:
        raise WorkerError(503, DETECTOR_ERROR)
    cv2.setNumThreads(2)
    return detectors[runtime](Path(model), device=device), runtime


def handle_request(payload, detector_factory=_open_detector):
    try:
        decoded = list(_decode_frames(_validate_request(payload)))
        detector, runtime = detector_factory()
        tracking = TemporalObservations(threshold=detector.threshold)
        frames = []
        observations = []
        for timestamp, pixels in decoded:
            boxes, ended = tracking.update(timestamp, detector.detect(pixels))
            frames.append({"time": timestamp, "boxes": [asdict(box) for box in boxes]})
            observations.extend(asdict(observation) for observation in ended)
        observations.extend(asdict(observation) for observation in tracking.finish())
        return {"ok": True, "result": {
            "schema_version": 1,
            "source": "cv_experimental",
            "runtime": runtime,
            "configured_target": detector.target,
            "fallback_reason": detector.fallback_reason,
            "model": asdict(detector.info),
            "sample_count": len(frames),
            "frames": frames,
            "observations": observations,
        }}
    except WorkerError as error:
        return {"ok": False, "status": error.status, "error": str(error)}
    except Exception:
        return {"ok": False, "status": 503, "error": DETECTOR_ERROR}


def main(source=None, destination=None):
    source = sys.stdin.buffer if source is None else source
    destination = sys.stdout if destination is None else destination
    data = source.read(MAX_REQUEST_BYTES + 1)
    if len(data) > MAX_REQUEST_BYTES:
        response = {"ok": False, "status": 413, "error": "Lot d’images trop volumineux."}
    else:
        try:
            payload = json.loads(data.decode("utf-8"))
        except (ValueError, RecursionError):
            response = {"ok": False, "status": 400, "error": "Requête JSON invalide."}
        else:
            with redirect_stdout(sys.stderr):
                response = handle_request(payload)
    print(json.dumps(response, ensure_ascii=True, allow_nan=False, separators=(",", ":")), file=destination)


if __name__ == "__main__":
    main()
