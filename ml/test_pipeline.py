"""Technical tests on SYNTHETIC geometric videos, not exam accuracy tests."""
import base64
import io
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parent))
import numpy as np
from PIL import Image
from cnn import CNN


def encode(a):
    out = io.BytesIO()
    Image.fromarray((a * 255).astype('uint8')).save(out, format='PNG')
    return base64.b64encode(out.getvalue()).decode()


def fixture(label, seed):
    rng = np.random.default_rng(seed)
    a = rng.uniform(0, .05, (32, 32)).astype('float32')
    if label == 0:
        a[8:24, 5:10] += .8
    elif label == 1:
        a[5:10, 8:24] += .8
    else:
        a[20:25, 20:25] += .8
    return a.clip(0, 1)


class PipelineTests(unittest.TestCase):
    def test_cnn_gradients(self):
        model = CNN()
        # Float64 improves finite-difference precision for the numerical check.
        for k in ('w','b','h','hb','o','ob'):
            setattr(model, k, getattr(model, k).astype('float64'))
        x = np.random.default_rng(1).random((2,32,32))
        y = np.array([0,2])
        _, grads = model.gradients(x,y)
        for name, index in [('w',(0,2,2)),('h',(50,3)),('o',(3,1)),('b',(0,)),('hb',(3,)),('ob',(1,))]:
            weight = getattr(model,name)
            original = weight[index]
            epsilon = 1e-5
            weight[index] = original + epsilon
            plus = model.gradients(x,y)[0]
            weight[index] = original - epsilon
            minus = model.gradients(x,y)[0]
            weight[index] = original
            self.assertAlmostEqual((plus-minus)/(2*epsilon), grads[name][index], delta=1e-5)

    def test_training_video_predictions_and_leakage(self):
        import cv2
        import engine
        with tempfile.TemporaryDirectory() as directory:
            old = engine.DATA
            engine.DATA = Path(directory)
            try:
                self.assertFalse(engine.status()['ready'])
                with self.assertRaises(ValueError):
                    engine.predict({'model':'knn','frames':[]})
                first = None
                for split_id, split in enumerate(('train','validation','test')):
                    for label in range(3):
                        for n in range(6 if split=='train' else 3):
                            image = encode(fixture(label,split_id*1000+label*100+n))
                            body={'image':image,'label':engine.LABELS[label],'split':split,'group':f'fixture-{split}'}
                            engine.add_sample(body)
                            if first is None: first = body
                with self.assertRaises(ValueError): engine.add_sample(first)
                with self.assertRaises(ValueError): engine.add_sample({**first,'split':'test','image':encode(fixture(0,999))})
                engine.add_sample({**first,'image':encode(fixture(0,997)),'video_id':'same-video'})
                with self.assertRaises(ValueError): engine.add_sample({**first,'split':'test','group':'other-group','image':encode(fixture(0,998)),'video_id':'same-video'})
                report = engine.train()
                self.assertEqual(set(report['models']),set(engine.MODELS))
                video_tests=[]
                for label in range(3):
                    file = str(Path(directory)/f'synthetic-{label}.avi')
                    writer=cv2.VideoWriter(file,cv2.VideoWriter_fourcc(*'MJPG'),5,(64,64))
                    self.assertTrue(writer.isOpened())
                    for n in range(10):
                        a=(fixture(label,5000+100*label+n)*255).astype('uint8')
                        writer.write(cv2.cvtColor(cv2.resize(a,(64,64)),cv2.COLOR_GRAY2BGR))
                    writer.release()
                    capture=cv2.VideoCapture(file)
                    frames=[]
                    while True:
                        ok,frame=capture.read()
                        if not ok: break
                        gray=cv2.cvtColor(frame,cv2.COLOR_BGR2GRAY)/255
                        frames.append({'time':len(frames)/5,'image':encode(gray)})
                    capture.release()
                    self.assertEqual(len(frames),10)
                    for model in engine.MODELS:
                        result=engine.predict({'model':model,'frames':frames})
                        self.assertEqual(len(result['predictions']),10)
                        self.assertTrue(all(p['label'] in engine.LABELS for p in result['predictions']))
                        correct=sum(p['label']==engine.LABELS[label] for p in result['predictions'])
                        video_tests.append({'fixture':label,'model':model,'frames':10,'correct_geometry_class':correct})
                # Never activate synthetic models in the application's real data directory.
                output={'scope':'TEST TECHNIQUE SUR FORMES GEOMETRIQUES SYNTHETIQUES. AUCUNE MESURE DE DETECTION DE TRICHE.', 'videos':3,'decoded_frames':30,'predictions':120,'video_tests':video_tests,'model_metrics_on_synthetic_images':report['models']}
                target=Path(__file__).resolve().parents[1]/'docs'/'ml-test-results.json'
                target.write_text(json.dumps(output,indent=2),encoding='utf8')
            finally:
                engine.DATA=old


if __name__=='__main__':
    unittest.main(verbosity=2)
