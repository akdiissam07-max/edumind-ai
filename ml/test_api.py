"""End-to-end HTTP checks with isolated synthetic data; never the user's DB."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import urllib.request
import urllib.error
sys.path.insert(0,str(Path(__file__).resolve().parent))
from test_pipeline import fixture,encode

ROOT=Path(__file__).resolve().parents[1]
BASE='http://127.0.0.1:3110'

def request(route,body=None):
    data=json.dumps(body).encode() if body is not None else None
    req=urllib.request.Request(BASE+route,data=data,headers={'Content-Type':'application/json'})
    try:
        with urllib.request.urlopen(req,timeout=180) as response:return response.status,json.load(response)
    except urllib.error.HTTPError as error:return error.code,json.load(error)

with tempfile.TemporaryDirectory() as directory:
    env={**os.environ,'PORT':'3110','EXAMWATCH_DATA_DIR':directory,'EXAMWATCH_ML_DATA':str(Path(directory)/'ml'),'EXAMWATCH_PYTHON':sys.executable}
    process=subprocess.Popen(['node','server.js'],cwd=ROOT,env=env,stdout=subprocess.DEVNULL,stderr=subprocess.PIPE)
    try:
        for _ in range(50):
            if process.poll() is not None:raise RuntimeError(process.stderr.read().decode())
            try:request('/api/state');break
            except OSError:time.sleep(.1)
        else:raise RuntimeError('Serveur de test inaccessible')
        assert request('/api/ml/status')[1]['ready'] is False
        assert request('/api/ml/train',{})[0]==400
        assert request('/api/sessions',{'room_id':1,'subject':'Test technique','start':'2026-12-20T08:00:00Z','end':'2026-12-20T10:00:00Z'})[0]==200
        frame={'time':0,'image':encode(fixture(1,12345))}
        assert request('/api/ml/predict',{'model':'knn','frames':[frame],'session_id':1})[0]==400
        for split_id,split in enumerate(('train','validation','test')):
            for label_id,label in enumerate(('normal','telephone_visible','regard_lateral')):
                for n in range(5 if split=='train' else 2):
                    code,result=request('/api/ml/sample',{'image':encode(fixture(label_id,split_id*1000+label_id*100+n)),'label':label,'split':split,'group':f'test-{split}','video_id':f'synthetic-{split}'})
                    assert code==200,result
        code,result=request('/api/ml/train',{})
        assert code==200,result
        for model in ('knn','svm','arbre','cnn'):
            code,result=request('/api/ml/predict',{'model':model,'frames':[frame],'session_id':1})
            assert code==200,result
            assert result['source']=='ml_experimental' and result['analysis_id']>0
        saved=request('/api/state')[1]
        assert any(e['source']=='ml_experimental' for e in saved['events'])
        assert request('/api/ml/status')[1]['ready'] is True
        assert request('/data/ml/active.json')[0]==404
        summary={'passed':True,'scope':'HTTP integration on synthetic images only','annotated_images':27,'trained_models':4,'inference_requests':4,'checks':['empty-model refusal','minimum data refusal','annotation','training','inference','persistent experimental event','private artifacts inaccessible']}
        (ROOT/'docs'/'ml-api-test-results.json').write_text(json.dumps(summary,indent=2),'utf8')
        print(json.dumps(summary))
    finally:
        process.terminate()
        process.wait(timeout=10)
