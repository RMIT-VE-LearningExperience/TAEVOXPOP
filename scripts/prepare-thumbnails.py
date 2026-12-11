"""Extract real educator portrait frames from the local source videos.

Optional asset-authoring helper; the committed thumbnails need no Python/FFmpeg
at runtime. Teacher names come from the supplied project catalogue, not from
image recognition. Video files and review answer IDs are never modified.
"""
import argparse
import hashlib
import json
import math
import re
import subprocess
from pathlib import Path

REPO=Path(__file__).resolve().parents[1]


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--media-root',type=Path,required=True)
    parser.add_argument('--measurements',type=Path,required=True)
    args=parser.parse_args()
    catalogue=REPO/'data/review.json'
    data=json.loads(catalogue.read_text())
    measurements={r['id']:r for r in json.loads(args.measurements.read_text())['selections']}
    dest=REPO/'Thumbnails';dest.mkdir(exist_ok=True)
    manifest=[]
    for teacher in sorted({s['teacher'] for s in data['sources']}):
        if teacher=='Paul Bozic':continue  # Source-specific portrait below; no current v005 excerpt.
        answer=next(a for a in data['answers'] if a['kind']=='current' and a['teacher']==teacher)
        source=next(s for s in data['sources'] if s['id']==answer['source_id'])
        measured=measurements[answer['id']]
        assert measured['teacher']==teacher
        assert measured['source']=='02_Media/'+source['relative_path']
        # Prefer a clear foreground face with both eyes separated in the frame.
        # These cached coordinates were measured during the earlier framing pass.
        def rank(sample):
            b=sample['face'];p=b['points']
            return b['score']+.2*math.dist(p[0],p[1])/b['w']
        # Visual review avoids a blink in these representative portraits.
        preferred={'Nat Bates':'start','Philip Pederson':'mid'}.get(teacher)
        sample=next(s for s in measured['samples'] if s['label']==preferred) if preferred else max(measured['samples'],key=rank)
        box=sample['face']
        crop_h=min(540,max(240,round(box['h']*2.45/2)*2))
        crop_w=round(crop_h*4/3/2)*2
        x=round(min(960-crop_w,max(0,box['x']+box['w']/2-crop_w/2))/2)*2
        y=round(min(540-crop_h,max(0,box['y']-box['h']*.55))/2)*2
        assert 0<=x<=960-crop_w and 0<=y<=540-crop_h
        time=round(measured['in_point']+sample['offset']+({'Nat Bates':.6}.get(teacher,0)),3)
        name='educator-'+re.sub(r'[^a-z0-9]+','-',teacher.lower()).strip('-')+'.jpg'
        path=dest/name
        subprocess.run(['ffmpeg','-v','error','-nostdin','-y','-ss',str(time),
            '-i',str(args.media_root/source['relative_path']),'-frames:v','1',
            '-vf',f'scale=960:540,crop={crop_w}:{crop_h}:{x}:{y},scale=480:360,setsar=1',
            '-q:v','3',str(path)],check=True)
        row=dict(teacher=teacher,path='Thumbnails/'+name,width=480,height=360,
                 source_id=source['id'],source_file=source['relative_path'],
                 source_time=time,selection_id=answer['id'],
                 sha256=hashlib.sha256(path.read_bytes()).hexdigest())
        manifest.append(row)
        for recording in data['sources']:
            if recording['teacher']==teacher:
                recording.update(thumbnail=row['path'],thumbnail_source=source['file_name'],thumbnail_time=time)
        print('THUMBNAIL',teacher,'from',answer['id'],flush=True)
    assert len(manifest)==20 and len({m['path'] for m in manifest})==20
    # Do not let a catalogue name override assign a different person's portrait.
    recording=next(s for s in data['sources'] if s['id']=='R1d6f6aedd6e9')
    assert recording['teacher']=='Paul Bozic'
    rel='Thumbnails/source-'+recording['id']+'.jpg'
    subprocess.run(['ffmpeg','-v','error','-nostdin','-y','-ss','40',
        '-i',str(args.media_root/recording['relative_path']),'-frames:v','1',
        '-vf','scale=960:540,crop=480:360:280:35,setsar=1','-q:v','3',str(REPO/rel)],check=True)
    recording.update(thumbnail=rel,thumbnail_source=recording['file_name'],thumbnail_time=40.0)
    manifest.append(dict(teacher=recording['teacher'],identity_status='User confirmed Paul Bozic on 11 December 2026; separate from Andy Barimah',
        path=rel,width=480,height=360,source_id=recording['id'],source_file=recording['relative_path'],source_time=40.0,
        selection_id=None,sha256=hashlib.sha256((REPO/rel).read_bytes()).hexdigest()))
    assert all(s.get('thumbnail') for s in data['sources'])
    catalogue.write_text(json.dumps(data,ensure_ascii=False,indent=2)+'\n')
    (REPO/'data/thumbnails.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2)+'\n')


if __name__=='__main__':main()
