"""Refresh interactive route samples. Run after the historical capture or use an empty cache."""
import argparse,os,collections,json
from pathlib import Path
import capture as c,landscape
from paths import groups
parser=argparse.ArgumentParser()
parser.add_argument('mode',choices=['wide','phone','side'])
parser.add_argument('ids',nargs='*',type=int)
args=parser.parse_args()
side=args.mode=='side'
compact=args.mode!='wide'
capture=landscape.capture if side else lambda p,s,click:c.capture(p,compact,s,click)
if side:c.path=landscape.path
def ready(seq):
    f=c.path(compact,seq).with_suffix('.json')
    if not f.exists():return False
    d=json.loads(f.read_text())
    return d['hit'] and not d['disabled'] and f.with_suffix('.png').exists()
jobs=collections.defaultdict(dict)
for i,(g,v) in groups().items():
    seq=c.route(v,compact)
    if args.ids and i not in args.ids:continue
    if all(ready(seq[:j+1]) for j in range(len(seq))):continue
    jobs[tuple(seq[:-1])][seq[-1]]=i
if not jobs:quit()
for name in ['art/full','art/landscape']:Path(name).mkdir(exist_ok=True,parents=True)
port=str(8913+['wide','phone','side'].index(args.mode))
exec(Path('base.py').read_text().replace('8875',port).replace('studio/apps/editor/dist',os.getenv('STUDIO_DIST','studio/apps/editor/dist')))
for prefix,items in jobs.items():
    p=None
    try:
        print(prefix,len(items),flush=True)
        p=page(1.5)
        p.wait_for_timeout(600)
        if compact:
            p.set_viewport_size(dict(width=820,height=390) if side else dict(width=390,height=830))
            p.wait_for_timeout(400)
        if (prefix or list(items))[0].startswith('#ih'):
            p.click('#home',timeout=4500);p.wait_for_timeout(700)
        for j in range(len(prefix)):
            seq=prefix[:j+1]
            if not ready(seq):c.path(compact,seq).with_suffix('.json').unlink(missing_ok=True)
            capture(p,seq,True)
        for name,i in items.items():
            seq=(*prefix,name)
            if not ready(seq):
                c.path(compact,seq).with_suffix('.json').unlink(missing_ok=True)
                try:capture(p,seq,False)
                except Exception as e:print('FAIL',i,name,str(e)[:110],flush=True)
    except Exception as e:print('FAIL',prefix,str(e)[:150],flush=True)
    finally:
        if p:p.close()
b.close()
missing=[(*prefix,name) for prefix,items in jobs.items() for name in items
         if not all(ready((*prefix,name)[:j+1]) for j in range(len(prefix)+1))]
if missing:raise SystemExit('Missing routes: '+str(missing))
