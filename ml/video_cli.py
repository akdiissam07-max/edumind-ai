"""Analyze an actual local video with trained models. No synthetic fallback.
Usage: python ml/video_cli.py video.mp4 --model svm --output report.json
Requires opencv-python-headless in addition to requirements.txt.
"""
import argparse
import base64
import json
from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parent))
import cv2
import engine

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('video')
    parser.add_argument('--model',choices=engine.MODELS,required=True)
    parser.add_argument('--output',required=True)
    parser.add_argument('--interval',type=float,default=1)
    parser.add_argument('--roi',nargs=4,type=float,default=[0,0,1,1],metavar=('X','Y','W','H'))
    args=parser.parse_args()
    if args.interval<=0: parser.error('interval must be positive')
    if not engine.status()['ready']: parser.error('Aucun modèle entraîné, aucune prédiction possible.')
    x,y,w,h=args.roi
    if min(x,y)<0 or min(w,h)<=0 or x+w>1 or y+h>1: parser.error('ROI invalide')
    cap=cv2.VideoCapture(args.video)
    if not cap.isOpened(): parser.error('Vidéo illisible')
    fps=cap.get(cv2.CAP_PROP_FPS)
    if fps<=0: cap.release(); parser.error('Cadence vidéo invalide')
    batch,results=[],[]
    index,next_time=0,0
    try:
        while True:
            ok,frame=cap.read()
            if not ok:break
            time=index/fps
            index+=1
            if time<next_time:continue
            next_time=time+args.interval
            height,width=frame.shape[:2]
            crop=frame[int(y*height):int((y+h)*height),int(x*width):int((x+w)*width)]
            if crop.size==0: raise ValueError('Région vide')
            ok,png=cv2.imencode('.png',cv2.resize(crop,(160,160)))
            if not ok: raise ValueError('Encodage impossible')
            batch.append({'time':time,'image':base64.b64encode(png).decode()})
            if len(batch)==30:
                results.extend(engine.predict({'model':args.model,'frames':batch})['predictions']);batch=[]
        if batch:results.extend(engine.predict({'model':args.model,'frames':batch})['predictions'])
        if not results:raise ValueError('Aucune image décodée')
    finally:cap.release()
    Path(args.output).write_text(json.dumps({'model':args.model,'run':engine.status()['report']['run'],'roi':args.roi,'source':'ml_experimental','predictions':results},indent=2),'utf8')
    print(f'{len(results)} images classifiées ; résultat : {args.output}')

if __name__=='__main__':main()
