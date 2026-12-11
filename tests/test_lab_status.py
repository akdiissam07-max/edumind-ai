import json
import os
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest


class LabStatusTests(unittest.TestCase):
    def test_standalone_status_reads_metadata_without_site_packages(self):
        worker = Path(__file__).resolve().parents[1] / 'ml' / 'lab_status.py'
        with TemporaryDirectory() as temporary:
            root = Path(temporary)
            (root / 'samples.json').write_text('[{"split":"train","label":"normal"}]', encoding='utf-8')
            (root / 'active.json').write_text('{"run":"test-fixture"}', encoding='utf-8')
            result = subprocess.run(
                [sys.executable, '-S', str(worker)], input=b'{"op":"status"}', capture_output=True,
                env={**os.environ, 'EXAMWATCH_ML_DATA': temporary}, check=True, timeout=5,
            )
            state = json.loads(result.stdout)['result']
            self.assertTrue(state['ready'])
            self.assertEqual(state['counts']['train']['normal'], 1)
            self.assertEqual(state['report']['run'], 'test-fixture')
