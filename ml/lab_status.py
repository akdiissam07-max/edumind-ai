"""Read laboratory metadata without importing the training dependencies."""
import json
import os
from pathlib import Path
import sys

LABELS = ['normal', 'telephone_visible', 'regard_lateral']
MODELS = ['knn', 'svm', 'arbre', 'cnn']


def data_directory():
    root = Path(__file__).resolve().parents[1]
    return Path(os.environ.get('EXAMWATCH_ML_DATA', root / 'data' / 'ml'))


def read_manifest(directory):
    file = directory / 'samples.json'
    return json.loads(file.read_text('utf-8')) if file.exists() else []


def read_status(directory):
    counts = {split: dict.fromkeys(LABELS, 0) for split in ('train', 'validation', 'test')}
    for sample in read_manifest(directory):
        split, label = sample['split'], sample['label']
        if split in counts and label in counts[split]:
            counts[split][label] += 1
    report = directory / 'active.json'
    active = json.loads(report.read_text('utf-8')) if report.exists() else None
    return {'ready': bool(active), 'models': MODELS if active else [], 'counts': counts,
            'report': active, 'labels': LABELS}


if __name__ == '__main__':
    try:
        if json.load(sys.stdin).get('op') != 'status':
            raise ValueError('Invalid metadata operation')
        print(json.dumps({'ok': True, 'result': read_status(data_directory())}))
    except Exception:
        print(json.dumps({'ok': False, 'kind': 'internal'}))
        sys.exit(1)
