"""Benchmark binaire OEP, avec partitions fixes et disjointes par participant."""
import argparse
import hashlib
import json
import platform
import re
import struct
import tempfile
import zlib
from pathlib import Path

import cv2
import numpy as np
import sklearn
from sklearn.dummy import DummyClassifier
from sklearn.metrics import classification_report, confusion_matrix

from engine import CNN, features, classical_models

SPLITS = {'train': (1, 2, 3, 10, 11), 'validation': (12,), 'test': (13, 14, 15)}
LABELS = ['hors_intervalle_annote', 'intervalle_annote']
STEP = 2  # secondes


def seconds(value):
    if not re.fullmatch(r'\d{4}', value) or int(value[-2:]) >= 60:
        raise ValueError(f'Horodatage MMSS invalide : {value}')
    return int(value[:2]) * 60 + int(value[2:])


def unpack_prefix(archive, destination):
    with archive.open('rb') as source, destination.open('wb') as target:
        header = source.read(30)
        if len(header) != 30 or header[:4] != b'PK\x03\x04':
            raise ValueError('Préfixe ZIP invalide')
        flags, method = struct.unpack_from('<HH', header, 6)
        if method != 8 or flags & 1:
            raise ValueError('Compression ZIP non prise en charge')
        name_size, extra_size = struct.unpack_from('<HH', header, 26)
        source.seek(name_size + extra_size, 1)
        inflater = zlib.decompressobj(-15)
        while block := source.read(65536):
            target.write(inflater.decompress(block))
            if inflater.eof:
                break


def decode(folder, limit, scratch):
    candidates = list(folder.glob('*1.avi')) + list(folder.glob('*1.avi.zip'))
    source, = candidates
    video = source
    if source.suffix == '.zip':
        if limit is None:
            raise ValueError('Un préfixe ZIP exige une durée de clip explicite')
        video = scratch / (folder.name + '.avi')
        unpack_prefix(source, video)
    intervals = []
    for line in (folder / 'gt.txt').read_text(encoding='utf-8-sig').splitlines():
        if not line.strip():
            continue
        start, end, _ = line.split()
        intervals.append((seconds(start), seconds(end)))
    reader = cv2.VideoCapture(str(video))
    try:
        fps = reader.get(cv2.CAP_PROP_FPS)
        duration = reader.get(cv2.CAP_PROP_FRAME_COUNT) / fps if fps > 0 else 0
        if not reader.isOpened() or not 0 < duration or not intervals:
            raise ValueError(f'Vidéo ou annotations illisibles : {folder.name}')
        if any(not 0 <= start <= end <= duration + 1 for start, end in intervals):
            raise ValueError(f'Annotation hors durée : {folder.name} ({duration:.1f} s)')
        frames, labels = [], []
        window = int(duration) if limit is None else min(limit, int(duration))
        frame_index = -1
        for time in range(0, window, STEP):
            target = round(time * fps)
            while frame_index < target:
                if not reader.grab():
                    raise ValueError(f'Image illisible : {folder.name} à {time} s')
                frame_index += 1
            ok, frame = reader.retrieve()
            if not ok:
                raise ValueError(f'Image illisible : {folder.name} à {time} s')
            cropped = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
            frames.append(cv2.resize(cropped, (32, 32), interpolation=cv2.INTER_AREA))
            labels.append(int(any(start <= time <= end for start, end in intervals)))
    finally:
        reader.release()
    with source.open('rb') as handle:
        digest = hashlib.file_digest(handle, 'sha256').hexdigest()
    counts = np.bincount(labels, minlength=2).tolist()
    print(f'{folder.name}: {duration:.1f} s, {counts}', flush=True)
    return (
        np.asarray(frames, dtype='float32') / 255,
        np.asarray(labels),
        {'subject': folder.name, 'duration_seconds': duration, 'counts': counts,
         'seconds_evaluated': window, 'source_bytes': source.stat().st_size,
         'source_kind': 'prefixe_zip' if source != video else 'avi',
         'source_sha256': digest, 'annotation_sha256': hashlib.sha256((folder / 'gt.txt').read_bytes()).hexdigest()},
    )


def metrics(truth, predicted):
    return {
        'classification': classification_report(
            truth, predicted, labels=[0, 1], target_names=LABELS, output_dict=True, zero_division=0
        ),
        'confusion_matrix': confusion_matrix(truth, predicted, labels=[0, 1]).tolist(),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('dataset', type=Path, help='Dossier OEP database')
    parser.add_argument('output', type=Path)
    parser.add_argument('--seconds', type=int, help='Limiter chaque vidéo à ses premières secondes')
    args = parser.parse_args()
    if args.seconds is not None and args.seconds < STEP:
        parser.error('--seconds doit être supérieur ou égal à 2')
    cv2.setNumThreads(1)
    report = {
        'dataset': 'MSU OEP, Kaggle v1', 'task': 'classification binaire par image',
        'labels': LABELS, 'sample_interval_seconds': STEP, 'partitions': {}, 'models': {},
        'versions': {'python': platform.python_version(), 'numpy': np.__version__,
                     'opencv': cv2.__version__, 'scikit-learn': sklearn.__version__},
    }
    sets = {}
    fingerprints = set()
    with tempfile.TemporaryDirectory() as directory:
        clips_by_split = {split: [decode(args.dataset / f'subject{n}', args.seconds, Path(directory))
                                 for n in subjects] for split, subjects in SPLITS.items()}
    for split, clips in clips_by_split.items():
        x, y, info = zip(*clips)
        for clip in info:
            if clip['source_sha256'] in fingerprints:
                raise ValueError('Vidéo dupliquée dans le protocole')
            fingerprints.add(clip['source_sha256'])
        report['partitions'][split] = info
        truth = np.concatenate(y)
        if len(set(truth)) != 2:
            raise ValueError(f'Classe absente : {split}')
        sets[split] = np.concatenate(x), truth

    x, y = sets['train']
    test_x, test_y = sets['test']
    fx, ft = features(x), features(test_x)
    models = classical_models(len(y))
    models['majoritaire'] = DummyClassifier(strategy='most_frequent')
    predictions = {}
    for name, model in models.items():
        model.fit(fx, y)
        predictions[name] = model.predict(ft)
    cnn = CNN(classes=2)
    # Balance only the training partition. Validation and test keep natural prevalence.
    rng = np.random.default_rng(42)
    groups = [np.flatnonzero(y == label) for label in (0, 1)]
    indices = rng.permutation(np.concatenate([
        rng.choice(group, max(map(len, groups)), replace=len(group) < max(map(len, groups)))
        for group in groups
    ]))
    history = cnn.fit(x[indices], y[indices], sets['validation'])
    report['cnn_selected_epoch'] = min(history, key=lambda row: row['validation_loss'])['epoch']
    predictions['cnn'] = cnn.predict_proba(test_x).argmax(axis=1)
    for name, predicted in predictions.items():
        result = metrics(test_y, predicted)
        result['by_test_video'] = {}
        offset = 0
        for video in report['partitions']['test']:
            end = offset + sum(video['counts'])
            result['by_test_video'][video['subject']] = metrics(test_y[offset:end], predicted[offset:end])
            offset = end
        report['models'][name] = result
        print(name, result['classification']['macro avg']['f1-score'], flush=True)
    args.output.write_text(json.dumps(report, indent=2) + '\n', encoding='utf-8')


if __name__ == '__main__':
    main()
