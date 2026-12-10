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
from time import perf_counter

import cv2
import numpy as np
import sklearn
from sklearn.dummy import DummyClassifier
from sklearn.metrics import balanced_accuracy_score, classification_report, confusion_matrix

from engine import CNN, features, classical_models

SPLITS = {'train': (1, 2, 3, 10, 11), 'validation': (12,), 'test': (13, 14, 15)}
LABELS = ['hors_intervalle_annote', 'intervalle_annote']
STEP = 2  # secondes
MIN_ALERT_SAMPLES = 2
VALIDATION_CANDIDATES = {
    'knn': [{}, {'kneighborsclassifier__n_neighbors': 3}, {'kneighborsclassifier__n_neighbors': 11}],
    'svm': [{}, {'svc__C': 0.1}, {'svc__C': 10}],
    'arbre': [{}, {'max_depth': 3}, {'max_depth': 10}],
}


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
        expected_frames = int(reader.get(cv2.CAP_PROP_FRAME_COUNT))
        duration = expected_frames / fps if fps > 0 else 0
        if not reader.isOpened() or not 0 < duration or not intervals:
            raise ValueError(f'Vidéo ou annotations illisibles : {folder.name}')
        if any(not 0 <= start <= end <= duration + 1 for start, end in intervals):
            raise ValueError(f'Annotation hors durée : {folder.name} ({duration:.1f} s)')
        frames, labels = [], []
        window = duration if limit is None else min(limit, int(duration))
        frame_index = -1
        for time in range(0, int(np.ceil(window)), STEP):
            target = round(time * fps)
            if target >= expected_frames:
                break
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
        if limit is None:
            # Validate the tail after the final sampled frame and check the AVI index.
            while reader.grab():
                frame_index += 1
            if frame_index + 1 != expected_frames:
                raise ValueError(f'Vidéo incomplète ou index incohérent : {folder.name}, '
                                 f'{frame_index + 1}/{expected_frames} images')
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
        'balanced_accuracy': balanced_accuracy_score(truth, predicted),
        'confusion_matrix': confusion_matrix(truth, predicted, labels=[0, 1]).tolist(),
    }


def alerts(truth, predicted, duration_seconds):
    """Consecutive positive samples form one alert, with a two-sample minimum."""
    edges = np.flatnonzero(np.diff(np.r_[0, predicted, 0]))
    segments = [(start, end) for start, end in zip(edges[::2], edges[1::2])
                if end - start >= MIN_ALERT_SAMPLES]
    false_segments = [(start, end) for start, end in segments if not truth[start:end].any()]
    accepted = np.zeros(len(truth), dtype=bool)
    for start, end in segments:
        accepted[start:end] = True
    reference_edges = np.flatnonzero(np.diff(np.r_[0, truth, 0]))
    reference = list(zip(reference_edges[::2], reference_edges[1::2]))
    found = sum(accepted[start:end].any() for start, end in reference)
    weights = np.minimum(STEP, np.maximum(0, duration_seconds - np.arange(len(truth)) * STEP))
    return {
        'alerts': len(segments), 'false_alerts': len(false_segments),
        'duration_seconds': duration_seconds,
        'false_alerts_per_hour': len(false_segments) * 3600 / duration_seconds,
        'false_alert_seconds': float(sum(weights[start:end].sum() for start, end in false_segments)),
        'negative_seconds_under_alert': float(weights[accepted & (truth == 0)].sum()),
        'reference_events': len(reference), 'detected_reference_events': int(found),
        'event_recall': found / len(reference) if reference else None,
    }


def timed_prediction(predict, inputs):
    predict(inputs[:1])
    started = perf_counter()
    predicted = predict(inputs)
    elapsed = perf_counter() - started
    return predicted, {'batch_images': len(inputs), 'batch_ms': elapsed * 1000,
                       'mean_ms_per_image': elapsed * 1000 / len(inputs)}


def tune_classical(train_x, train_y, validation_x, validation_y):
    selected, trials = {}, {}
    for name, candidates in VALIDATION_CANDIDATES.items():
        best_f1 = -1
        trials[name] = {'candidates': []}
        for params in candidates:
            candidate = classical_models(len(train_y))[name].set_params(**params)
            candidate.fit(train_x, train_y)
            prediction = candidate.predict(validation_x)
            score = metrics(validation_y, prediction)['classification']['macro avg']['f1-score']
            trials[name]['candidates'].append({'overrides': params, 'macro_f1': score})
            if score > best_f1:
                best_f1 = score
                selected[name] = candidate
                trials[name]['selected_overrides'] = params
    return selected, trials


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('dataset', type=Path, help='Dossier OEP database')
    parser.add_argument('output', type=Path)
    parser.add_argument('--seconds', type=int, help='Limiter chaque vidéo à ses premières secondes')
    parser.add_argument('--tune', action='store_true', help='Régler les modèles classiques sur la validation')
    for split, subjects in SPLITS.items():
        parser.add_argument(f'--{split}-subjects', type=int, nargs='+', default=subjects)
    args = parser.parse_args()
    if args.seconds is not None and args.seconds < STEP:
        parser.error('--seconds doit être supérieur ou égal à 2')
    splits = {split: getattr(args, f'{split}_subjects') for split in SPLITS}
    subject_ids = [n for ids in splits.values() for n in ids]
    if len(set(subject_ids)) != len(subject_ids) or not all(1 <= n <= 24 for n in subject_ids):
        parser.error('Les identifiants OEP doivent être distincts et compris entre 1 et 24')
    cv2.setNumThreads(1)
    report = {
        'dataset': 'MSU OEP, Kaggle v1', 'task': 'classification binaire par image',
        'labels': LABELS, 'sample_interval_seconds': STEP, 'partitions': {}, 'models': {},
        'full_recordings': args.seconds is None,
        'alert_rule': {'minimum_consecutive_positive_samples': MIN_ALERT_SAMPLES,
                       'false_alert': 'positive run with no annotated positive sample',
                       'denominator': 'total evaluated video hours'},
        'versions': {'python': platform.python_version(), 'numpy': np.__version__,
                     'opencv': cv2.__version__, 'scikit-learn': sklearn.__version__},
    }
    sets = {}
    fingerprints = set()
    with tempfile.TemporaryDirectory() as directory:
        clips_by_split = {split: [decode(args.dataset / f'subject{n}', args.seconds, Path(directory))
                                 for n in subjects] for split, subjects in splits.items()}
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
    if args.tune:
        validation_x, validation_y = sets['validation']
        models, trials = tune_classical(fx, y, features(validation_x), validation_y)
        report['validation_search'] = {'criterion': 'macro_f1', 'models': trials}
    else:
        models = classical_models(len(y))
        for model in models.values():
            model.fit(fx, y)
    models['majoritaire'] = DummyClassifier(strategy='most_frequent').fit(fx, y)
    models['toujours_positif'] = DummyClassifier(strategy='constant', constant=1).fit(fx, y)
    predictions, latency = {}, {}
    for name, model in models.items():
        predictions[name], latency[name] = timed_prediction(model.predict, ft)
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
    report['cnn_validation_history'] = history
    predictions['cnn'], latency['cnn'] = timed_prediction(
        lambda frames: cnn.predict_proba(frames).argmax(axis=1), test_x
    )
    for name, predicted in predictions.items():
        result = metrics(test_y, predicted)
        result['inference_latency'] = latency[name]
        result['by_test_video'] = {}
        offset = 0
        for video in report['partitions']['test']:
            end = offset + sum(video['counts'])
            truth_clip, predicted_clip = test_y[offset:end], predicted[offset:end]
            clip = metrics(truth_clip, predicted_clip)
            clip['alert_metrics'] = alerts(truth_clip, predicted_clip, video['seconds_evaluated'])
            result['by_test_video'][video['subject']] = clip
            offset = end
        per_video = [clip['alert_metrics'] for clip in result['by_test_video'].values()]
        duration = sum(clip['duration_seconds'] for clip in per_video)
        false_count = sum(clip['false_alerts'] for clip in per_video)
        result['alert_metrics'] = {
            'alerts': sum(clip['alerts'] for clip in per_video), 'false_alerts': false_count,
            'duration_seconds': duration, 'false_alerts_per_hour': false_count * 3600 / duration,
        }
        summary = result['alert_metrics']
        for field in ('false_alert_seconds', 'negative_seconds_under_alert',
                      'reference_events', 'detected_reference_events'):
            summary[field] = sum(clip[field] for clip in per_video)
        summary['event_recall'] = (summary['detected_reference_events'] / summary['reference_events']
                                   if summary['reference_events'] else None)
        report['models'][name] = result
        print(name, result['classification']['macro avg']['f1-score'], flush=True)
    args.output.write_text(json.dumps(report, indent=2) + '\n', encoding='utf-8')


if __name__ == '__main__':
    main()
