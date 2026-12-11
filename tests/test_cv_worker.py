from base64 import b64encode
from dataclasses import dataclass
import io
import json
import os
from struct import pack
import unittest
from unittest.mock import patch
from zlib import crc32

import cv2
import numpy as np

from cv_observations import Detection
from cv_worker import MAX_REQUEST_BYTES, handle_request, main


def data_uri(raw):
    return "data:image/png;base64," + b64encode(raw).decode("ascii")


def png_bytes():
    ok, png = cv2.imencode(".png", np.zeros((4, 5, 3), dtype=np.uint8))
    assert ok
    return png.tobytes()


def png_chunk(kind, payload):
    return pack(">I", len(payload)) + kind + payload + pack(">I", crc32(kind + payload))


def frame(time, image=None):
    return {"time": time, "image": data_uri(png_bytes()) if image is None else image}


@dataclass(frozen=True)
class Model:
    id: str = "test"


class Detector:
    info = Model()
    target = "cpu"
    fallback_reason = None
    threshold = .45

    def __init__(self):
        self.shapes = []

    def detect(self, pixels):
        self.shapes.append(pixels.shape)
        return (Detection("phone", .9, (.1, .2, .3, .4)),)


class CVWorkerTests(unittest.TestCase):
    def test_valid_png_frames_only_return_ephemeral_boxes_and_intervals(self):
        detector = Detector()
        response = handle_request({"frames": [frame(0), frame(.5)]}, lambda: (detector, "stub"))
        self.assertTrue(response["ok"])
        result = response["result"]
        self.assertEqual(detector.shapes, [(4, 5, 3), (4, 5, 3)])
        self.assertEqual(result["configured_target"], "cpu")
        self.assertEqual(result["runtime"], "stub")
        self.assertEqual(result["sample_count"], 2)
        self.assertNotIn("image", result["frames"][0])
        self.assertEqual(result["frames"][0]["boxes"][0]["track_id"],
                         result["frames"][1]["boxes"][0]["track_id"])
        self.assertEqual(result["observations"], [{
            "track_id": 1, "label": "phone", "start": 0.0, "end": .5,
            "samples": 2, "peak_confidence": .9, "box": (.1, .2, .3, .4)
        }])

    def test_invalid_payloads_do_not_open_the_detector(self):
        image = png_bytes()
        oversized_header = pack(">IIBBBBB", 1001, 1000, 8, 2, 0, 0, 0)
        oversized_png = image[:8] + png_chunk(b"IHDR", oversized_header) + image[33:]
        apng = image[:33] + png_chunk(b"acTL", pack(">II", 1, 0)) + image[33:]
        for request, status in [
            ([], 400),
            ({"frames": []}, 400),
            ({"frames": [frame(n) for n in range(9)]}, 400),
            ({"frames": [frame(0)], "model": "user-chosen.onnx"}, 400),
            ({"frames": [{**frame(0), "path": "client.png"}]}, 400),
            ({"frames": [frame(True)]}, 400),
            ({"frames": [frame(10 ** 999)]}, 400),
            ({"frames": [frame(float("nan"))]}, 400),
            ({"frames": [frame(1), frame(1)]}, 400),
            ({"frames": [frame(2), frame(1)]}, 400),
            ({"frames": [frame(0, "data:image/jpeg;base64,AA==")]}, 400),
            ({"frames": [frame(0, "data:image/png;base64,xx@=")]}, 400),
            ({"frames": [frame(0, data_uri(image[:-1]))]}, 400),
            ({"frames": [frame(0, data_uri(image + image))]}, 400),
            ({"frames": [frame(0, data_uri(apng))]}, 400),
            ({"frames": [frame(0, data_uri(oversized_png))]}, 413),
            ({"frames": [frame(0, data_uri(b"\0" * 800001))]}, 413),
        ]:
            with self.subTest(status=status, request_type=type(request)):
                def fail():
                    self.fail("The detector must not load the model before input is verified")
                self.assertEqual(handle_request(request, fail)["status"], status)

    def test_main_outputs_a_single_public_failure_without_private_details(self):
        with patch.dict(os.environ, {"EXAMWATCH_CV_MODEL": "private-folder/model.onnx"}):
            stream = io.StringIO()
            main(io.BytesIO(json.dumps({"frames": [frame(0)]}).encode()), stream)
        self.assertEqual(len(stream.getvalue().splitlines()), 1)
        self.assertEqual(json.loads(stream.getvalue())["status"], 503)
        self.assertNotIn("private-folder", stream.getvalue())
        for data, status in [(b"\xff", 400), (b" " * (MAX_REQUEST_BYTES + 1), 413)]:
            stream = io.StringIO()
            main(io.BytesIO(data), stream)
            self.assertEqual(json.loads(stream.getvalue())["status"], status)


if __name__ == "__main__":
    unittest.main()
