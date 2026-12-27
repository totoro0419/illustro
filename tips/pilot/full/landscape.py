"""Run from tips/pilot. Optional worker split: landscape.py 0 2, landscape.py 1 2."""
import collections, sys, os, json
from pathlib import Path
if __package__:
    from . import capture as c
else:
    import capture as c

root = Path("art/landscape")
base_path = c.path
def path(m, seq):
    return root / base_path(True, seq).name

def valid(seq):
    dst = path(True, seq)
    try:
        meta = json.loads(dst.with_suffix('.json').read_text())
    except (FileNotFoundError, ValueError):
        return False
    return not meta['disabled'] and meta['hit'] and dst.with_suffix('.png').exists()

def capture(p, seq, click):
    dst = path(True, seq)
    if not valid(seq):
        dst.with_suffix('.json').unlink(missing_ok=True)
        if not seq[-1].startswith(('@','?')):
            # A sticky close button can cover a perfectly "visible" row.
            target = c.loc(p, seq[-1])
            target.wait_for(state='visible',timeout=2400)
            target.evaluate('''e=>{
                const r=e.getBoundingClientRect();
                const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
                if(!hit || !e.contains(hit)) e.scrollIntoView({block:"center", behavior:"instant"});
            }''')
    if seq[-1] != '@draw':
        return c.capture(p, True, seq, click)
    if not dst.with_suffix('.json').exists():
        p.mouse.move(5,54)
        p.screenshot(path=str(dst)+'.png', animations='disabled')
        dst.with_suffix('.json').write_text(json.dumps(dict(
            seq=seq, rect=[335,183,150,49], label='一筆描く', disabled=False, hit=True), ensure_ascii=False))
    if click:
        p.mouse.move(340,190)
        p.mouse.down()
        p.mouse.move(480,214,steps=9)
        p.mouse.up()
        p.wait_for_timeout(460)

routes = {k:c.route(v, True) for g in ['early','mid','fx','late'] for k,v in c.read(g).items()}
routes["lens"] = ['#handTools','#studioEffects','.raster-effects > summary','種類を選ぶ','レンズぼかし']
def missing(s):
    return any(not valid(s[:i+1]) for i in range(len(s)))

if __name__=='__main__':
    root.mkdir(parents=True, exist_ok=True)
    c.path = path
    worker, stride = map(int,sys.argv[1:3]) if len(sys.argv)>2 else (0,1)
    port = os.environ.get('PORT', str(8920+worker))
    jobs = collections.defaultdict(dict)
    for k, s in routes.items():
        jobs[tuple(s[:-1])][s[-1]] = k
    exec(Path('base.py').read_text().replace('8875',port).replace('750)','280)'))
    for pref,ends in list(jobs.items())[worker::stride]:
        if not any(missing((*pref,a)) for a in ends): continue
        print('capture',pref,ends,flush=True)
        p=None
        try:
            p=page(1.5)
            p.set_default_timeout(2200)
            p.set_viewport_size(dict(width=820,height=390))
            p.wait_for_timeout(430)
            if (pref or list(ends))[0].startswith('#ih'):
                p.click('#home',timeout=4500)
                p.wait_for_timeout(900)
            for i in range(len(pref)): capture(p,pref[:i+1],True)
            for a,k in ends.items():
                if valid((*pref,a)): continue
                try: capture(p,(*pref,a),False)
                except Exception as e: print('FAIL',k,a,str(e)[:180],flush=True)
        except Exception as e: print('FAIL prefix',pref,str(e)[:190],flush=True)
        if p: p.close()
    b.close()
    print("Remaining:", {k:s for k,s in routes.items() if missing(s)})
