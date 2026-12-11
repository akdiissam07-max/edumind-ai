import unittest

from cv_observations import Detection, TemporalObservations, interest_region


class ObservationTests(unittest.TestCase):
    def test_tracks_and_consolidates_by_label_and_time(self):
        tracker = TemporalObservations()
        phone = Detection("phone", .62, (.2, .2, .4, .4))
        shifted = Detection("phone", .81, (.22, .2, .42, .4))
        person = Detection("person", .92, (.2, .2, .4, .4))
        frame, ended = tracker.update(0, [phone, person])
        tags = {d.label: d.track_id for d in frame}
        self.assertEqual(ended, ())
        self.assertNotEqual(tags["phone"], tags["person"])
        frame, _ = tracker.update(1, [shifted])
        self.assertEqual(frame[0].track_id, tags["phone"])
        _, ended = tracker.update(3, [])
        self.assertEqual(len(ended), 1)
        event = ended[0]
        self.assertEqual((event.label, event.start, event.end, event.samples), ("phone", 0, 1, 2))
        self.assertAlmostEqual(event.peak_confidence, .81)
        self.assertEqual(tracker.finish(), ())

    def test_thresholds_invalid_inputs_and_roi(self):
        tracker = TemporalObservations(threshold=.7)
        self.assertEqual(tracker.update(0, [Detection("phone", .5, (.2, .2, .4, .4))]), ((), ()))
        with self.assertRaises(ValueError):
            tracker.update(-1, [])
        with self.assertRaises(ValueError):
            Detection("person", 1.1, (.1, .1, .2, .3))
        with self.assertRaises(ValueError):
            Detection("person", .9, (.5, .5, .2, .3))
        with self.assertRaises(ValueError):
            Detection("unmapped", .9, (.1, .1, .2, .3))
        for actual, expected in zip(interest_region((0, .4, 1, .6), .5), (0, .3, 1, .7)):
            self.assertAlmostEqual(actual, expected)
