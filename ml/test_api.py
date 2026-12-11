"""End-to-end HTTP checks with isolated synthetic data; never the user's DB."""
import json
from contextlib import closing
import sqlite3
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
sys.path.insert(0, str(ROOT/'tests'))
from auth_fixture import login, provision, fixture_otp
BASE='http://127.0.0.1:3110'

def request(route,body=None):
    data=json.dumps(body).encode() if body is not None else None
    req=urllib.request.Request(BASE+route,data=data,headers={'Content-Type':'application/json','Origin':BASE})
    try:
        with opener.open(req,timeout=180) as response:return response.status,json.load(response)
    except urllib.error.HTTPError as error:return error.code,json.load(error)

with tempfile.TemporaryDirectory() as directory:
    env={**os.environ,'PORT':'3110','EXAMWATCH_DATA_DIR':directory,'EXAMWATCH_ML_DATA':str(Path(directory)/'ml'),'EXAMWATCH_PYTHON':sys.executable}
    secret = provision(ROOT,env)
    process=subprocess.Popen(['node','server.js'],cwd=ROOT,env=env,stdout=subprocess.DEVNULL,stderr=subprocess.PIPE)
    try:
        for _ in range(50):
            if process.poll() is not None:raise RuntimeError(process.stderr.read().decode())
            try:
                opener=login(BASE, otp=fixture_otp(secret))
                request('/api/state')
                break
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
               # Test atomicity of ML analysis persistence
        db_path = Path(directory) / 'examwatch.sqlite'
        audit_before = request('/api/audit')[1]['entries']
        persisted = [entry for entry in audit_before if entry['action'] == 'analysis.persist']
        assert len(persisted) == 4
        assert {entry['resource_id'] for entry in persisted} == {1, 2, 3, 4}
        assert all(entry['actor_id'] == 1 and entry['session_id'] == 1 for entry in persisted)
        assert all('frames' not in entry and 'result' not in entry for entry in persisted)

        with closing(sqlite3.connect(db_path)) as connection, connection:
            analyses_before = connection.execute(
                'SELECT COUNT(*) FROM analyses'
            ).fetchone()[0]

            events_before = connection.execute(
                'SELECT COUNT(*) FROM events'
            ).fetchone()[0]

            connection.execute("""
                CREATE TRIGGER test_fail_ml_event
                BEFORE INSERT ON events
                WHEN NEW.source = 'ml_experimental'
                BEGIN
                    SELECT RAISE(ABORT, 'TEST_EVENT_FAILURE');
                END;
            """)

        try:
            code, result = request('/api/ml/predict', {
                'model': 'knn',
                'frames': [frame],
                'session_id': 1
            })

            assert code >= 400, (
                'Expected event insertion failure', result
            )

            assert code == 500 and result['error'] == 'Erreur interne du serveur', result
            assert result['request_id'] and 'TEST_EVENT_FAILURE' not in str(result), result

            with closing(sqlite3.connect(db_path)) as connection, connection:
                analyses_after = connection.execute(
                    'SELECT COUNT(*) FROM analyses'
                ).fetchone()[0]

                events_after = connection.execute(
                    'SELECT COUNT(*) FROM events'
                ).fetchone()[0]

            assert analyses_after == analyses_before, (
                f'Atomicity failure: analyses before='
                f'{analyses_before}, after={analyses_after}'
            )

            assert events_after == events_before, (
                'Unexpected partial event insertion'
            )

            assert request('/api/audit')[1]['entries'] == audit_before
            print('ML transaction rollback and audit: OK')

        finally:
            with closing(sqlite3.connect(db_path)) as connection, connection:
                connection.execute(
                    'DROP TRIGGER IF EXISTS test_fail_ml_event'
                )
        saved=request('/api/state')[1]
        assert any(e['source']=='ml_experimental' for e in saved['events'])
        assert request('/api/ml/status')[1]['ready'] is True
        assert request('/data/ml/active.json')[0]==404
        assert request('/api/ml/predict', {'model':'knn','frames':[frame]*31,'session_id':1})[0]==400
        # Prime the temporary quota to test the HTTP boundary without retraining.
        if time.time() % 900 > 898:
            time.sleep(900 - time.time() % 900 + .05)
        with closing(sqlite3.connect(db_path)) as connection, connection:
            connection.execute(
                "UPDATE ml_request_quota SET bucket=?, attempts=3 WHERE account_id=1 AND operation='train'",
                (int(time.time()) // 900,),
            )
        quota_request = urllib.request.Request(
            BASE+'/api/ml/train', data=b'{}',
            headers={'Content-Type':'application/json', 'Origin':BASE},
        )
        try:
            with opener.open(quota_request, timeout=5):
                raise AssertionError('Expected the training quota to block the request')
        except urllib.error.HTTPError as blocked:
            assert blocked.code==429
            assert 1<=int(blocked.headers['Retry-After'])<=900
            assert json.load(blocked)['request_id']
        summary={'passed':True,'scope':'HTTP integration on synthetic images only','annotated_images':27,'trained_models':4,'inference_requests':4,'checks':['empty-model refusal','minimum data refusal','annotation','training','inference','persistent experimental event','private artifacts inaccessible','atomic ML transaction rollback','analysis audit attribution and rollback','oversized prediction batch rejected','training quota and Retry-After']}
        (ROOT/'docs'/'ml-api-test-results.json').write_text(json.dumps(summary,indent=2),'utf8')
        print(json.dumps(summary))
    finally:
        process.terminate()
        process.wait(timeout=10)
