from dataclasses import replace
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

import numpy as np

from cv_video import NanoDet, NANODET, _model_bytes


class NanoDetTests(unittest.TestCase):
    def test_decode_pairs_tensors_by_shape_not_provider_order(self):
        net = NanoDet.__new__(NanoDet)
        net.info = NANODET
        net.threshold = .45
        scores = [np.zeros((1, side * side, 80), np.float32) for side in (52, 26, 13)]
        boxes = [np.zeros((1, side * side, 32), np.float32) for side in (52, 26, 13)]
        scores[0][0, 26 * 52 + 26, 67] = .90
        detections = net._decode(boxes + scores, (0, 0, 416, 416))
        self.assertEqual(len(detections), 1)
        self.assertEqual(detections[0].label, "phone")
        self.assertAlmostEqual(detections[0].confidence, .9)
        self.assertLess(detections[0].box[0], .5)
        self.assertGreater(detections[0].box[2], .5)
        with self.assertRaisesRegex(ValueError, "tensor pairs"):
            net._decode(boxes + scores[:-1], (0, 0, 416, 416))

    def test_model_integrity_is_checked_before_loading(self):
        with TemporaryDirectory() as folder:
            file = Path(folder) / "model.onnx"
            descriptor = replace(NANODET, size=3, sha256=sha256(b"abc").hexdigest())
            with self.assertRaisesRegex(ValueError, "missing"):
                _model_bytes(file, descriptor)
            file.write_bytes(b"abc")
            self.assertEqual(_model_bytes(file, descriptor), b"abc")
            file.write_bytes(b"abd")
            with self.assertRaisesRegex(ValueError, "SHA-256"):
                _model_bytes(file, descriptor)
