"""Local ML engine; stdin/stdout JSON. Models are trained only from annotated images.
Train/validation/test groups cannot overlap. No biometric identification.
"""
import base64
import binascii
import hashlib
import io
import json
import os
from pathlib import Path
import sys
import time
import uuid

import joblib
import numpy as np
from PIL import Image, UnidentifiedImageError
from sklearn.metrics import classification_report, confusion_matrix
from sklearn.neighbors import KNeighborsClassifier
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.svm import SVC
from sklearn.tree import DecisionTreeClassifier
from cnn import CNN

ROOT = Path(__file__).resolve().parents[1]
DATA = Path(os.environ.get('EXAMWATCH_ML_DATA', ROOT / 'data' / 'ml'))
LABELS = ['normal', 'telephone_visible', 'regard_lateral']
MODELS = ['knn', 'svm', 'arbre', 'cnn']


MAX_ANNOTATIONS = 1500


class PublicMlError(ValueError):
    """An application message that is safe to return over HTTP."""


def image_array(encoded):
    raw = base64.b64decode(encoded.split(',')[-1], validate=True)
    if len(raw) > 2_000_000:
        raise PublicMlError('Image trop volumineuse')
    with Image.open(io.BytesIO(raw)) as im:
        if im.width * im.height > 4_000_000:
            raise PublicMlError('Image limitée à 4 mégapixels')
        return np.asarray(im.convert('L').resize((32, 32)), dtype='float32') / 255


def features(images):
    # Shared deterministic pixel + gradient representation, identical train/infer.
    small = images.reshape(-1, 16, 2, 16, 2).mean(axis=(2, 4))
    dx = np.diff(small, axis=2, append=small[:, :, -1:])
    dy = np.diff(small, axis=1, append=small[:, -1:, :])
    return np.concatenate([a.reshape(len(images), -1) for a in (small, dx, dy)], axis=1)


def manifest():
    file = DATA / 'samples.json'
    return json.loads(file.read_text('utf8')) if file.exists() else []


def status():
    rows = manifest()
    counts = {split: {label: sum(r['split'] == split and r['label'] == label for r in rows) for label in LABELS} for split in ('train', 'validation', 'test')}
    p = DATA / 'active.json'
    active = json.loads(p.read_text('utf8')) if p.exists() else None
    return {'ready': bool(active), 'models': MODELS if active else [], 'counts': counts, 'report': active, 'labels': LABELS}


def add_sample(b):
    rows = manifest()
    if len(rows) >= MAX_ANNOTATIONS:
        raise PublicMlError('Le laboratoire est limité à 1 500 annotations.')
    label, split, group = b['label'], b['split'], str(b['group']).strip()
    if label not in LABELS or split not in ('train', 'validation', 'test') or not group or len(group) > 100:
        raise PublicMlError('Annotation, partition ou groupe invalide')
    if any(r['group'] == group and r['split'] != split for r in rows):
        raise PublicMlError('Ce groupe appartient déjà à une autre partition. Séparez les personnes/vidéos.')
    video_id = str(b.get('video_id', ''))[:64]
    if video_id and any(r.get('video_id') == video_id and r['split'] != split for r in rows):
        raise PublicMlError('Cette même vidéo est déjà utilisée dans une autre partition.')
    array = image_array(b['image'])
    digest = hashlib.sha256(array.tobytes()).hexdigest()
    if any(r['sha256'] == digest for r in rows):
        raise PublicMlError('Cette image est déjà annotée (doublon)')
    sid = uuid.uuid4().hex
    DATA.mkdir(parents=True, exist_ok=True)
    np.save(DATA / (sid + '.npy'), array, allow_pickle=False)
    rows.append({'id': sid, 'label': label, 'split': split, 'group': group, 'video_id': video_id, 'sha256': digest})
    # A worker timeout must leave the previous manifest readable.
    pending = DATA / 'samples.tmp'
    pending.write_text(json.dumps(rows, indent=2), 'utf8')
    pending.replace(DATA / 'samples.json')
    return status()


def classical_models(sample_count):
    return {
        'knn': make_pipeline(StandardScaler(), KNeighborsClassifier(n_neighbors=min(5, sample_count), weights='distance')),
        'svm': make_pipeline(StandardScaler(), SVC(C=1, kernel='rbf', class_weight='balanced')),
        'arbre': DecisionTreeClassifier(max_depth=6, min_samples_leaf=2, class_weight='balanced', random_state=42),
    }


def train():
    rows = manifest()
    if len(rows) > MAX_ANNOTATIONS:
        raise PublicMlError('Le laboratoire est limité à 1 500 annotations.')
    sets = {}
    for split in ('train', 'validation', 'test'):
        part = [r for r in rows if r['split'] == split]
        if any(sum(r['label'] == label for r in part) < (5 if split == 'train' else 2) for label in LABELS):
            raise PublicMlError('Par classe : au moins 5 images train, 2 validation et 2 test, avec groupes séparés.')
        sets[split] = (np.stack([np.load(DATA / (r['id'] + '.npy'), allow_pickle=False) for r in part]), np.array([LABELS.index(r['label']) for r in part]))
    groups = {split: {r['group'] for r in rows if r['split'] == split} for split in sets}
    if any(groups[a] & groups[b] for a, b in [('train','test'),('train','validation'),('validation','test')]):
        raise PublicMlError('Fuite de données entre partitions')
    run = uuid.uuid4().hex
    out = DATA / 'models' / run
    out.mkdir(parents=True)
    x, y = sets['train']
    fx = features(x)
    models = classical_models(len(y))
    report = {'run': run, 'created': time.time(), 'labels': LABELS, 'scope': 'Classification expérimentale de la région sélectionnée ; aucune preuve de triche.', 'groups': {k: sorted(v) for k, v in groups.items()}, 'samples': {k: len(v[1]) for k,v in sets.items()}, 'models': {}}
    test_x, test_y = sets['test']
    for name, model in models.items():
        model.fit(fx, y)
        pred = model.predict(features(test_x))
        joblib.dump(model, out / (name + '.joblib'))
        report['models'][name] = metrics(test_y, pred)
    cnn = CNN(len(LABELS))
    history = cnn.fit(x, y, sets['validation'])
    cnn.save(out / 'cnn.npz')
    report['models']['cnn'] = metrics(test_y, cnn.predict_proba(test_x).argmax(axis=1))
    report['cnn_history'] = history
    # Publish model set atomically only after all four have completed.
    temp = DATA / 'active.tmp'
    temp.write_text(json.dumps(report, indent=2), 'utf8')
    temp.replace(DATA / 'active.json')
    return report


def metrics(y, pred):
    return {'classification': classification_report(y, pred, labels=list(range(len(LABELS))), target_names=LABELS, output_dict=True, zero_division=0), 'confusion_matrix': confusion_matrix(y, pred, labels=list(range(len(LABELS)))).tolist()}


def predict(b):
    active = status()['report']
    if not active:
        raise PublicMlError('Aucun modèle entraîné. Annotez les vidéos puis lancez un entraînement.')
    name = b['model']
    if name not in MODELS:
        raise PublicMlError('Modèle inconnu')
    frames = b['frames']
    if not 1 <= len(frames) <= 30:
        raise PublicMlError('Un lot contient 1 à 30 images')
    if any(not np.isfinite(float(f['time'])) or float(f['time']) < 0 for f in frames):
        raise PublicMlError('Horodatage vidéo invalide')
    images = np.stack([image_array(f['image']) for f in frames])
    out = DATA / 'models' / active['run']
    if name == 'cnn':
        scores = CNN.load(out / 'cnn.npz').predict_proba(images)
        pred = scores.argmax(axis=1)
        score = scores.max(axis=1)
    else:
        # These artifacts are produced locally, never accepted via upload.
        model = joblib.load(out / (name + '.joblib'))
        fx = features(images)
        pred = model.predict(fx)
        score = model.predict_proba(fx).max(axis=1) if name != 'svm' else [None] * len(pred)
    return {'model': name, 'run': active['run'], 'source': 'ml_experimental', 'predictions': [{'time': float(f['time']), 'label': LABELS[int(p)], 'score': None if s is None else float(s)} for f,p,s in zip(frames,pred,score)], 'warning': 'Scores non calibrés. Classification de région, sans identité automatique. Revue humaine requise.'}


if __name__ == '__main__':
    try:
        body = json.loads(sys.stdin.read())
        result = {'status': lambda: status(), 'sample': lambda: add_sample(body), 'train': train, 'predict': lambda: predict(body)}[body['op']]()
        print(json.dumps({'ok': True, 'result': result}, ensure_ascii=True))
    except PublicMlError as exc:
        print(json.dumps({'ok': False, 'kind': 'input', 'error': str(exc)}, ensure_ascii=True))
        sys.exit(2)
    except (UnidentifiedImageError, binascii.Error, Image.DecompressionBombError):
        print(json.dumps({'ok': False, 'kind': 'input', 'error': 'Image invalide'}))
        sys.exit(2)
    except Exception:
        print(json.dumps({'ok': False, 'kind': 'internal'}))
        sys.exit(1)
