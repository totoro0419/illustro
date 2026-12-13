"""Re-run audit inputs against the real CPU blend and built effect worker.
python scripts/action-workspace-editor/compare.py <action-workspace-editor build folder>
Requires Git objects for R2 and audit, Playwright, and npm ci.
"""
from pathlib import Path
from tempfile import TemporaryDirectory
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from threading import Thread
from functools import partial
import sys,subprocess,os,base64,json
from playwright.sync_api import sync_playwright

r2='b6170f6137749b57550c1ca0cf190a7bcefe57e3'
audit='a783d06dd5a38827e64a72df26d022e037634280:docs/action-workspace/capability-audit/'
site=Path(sys.argv[1]).resolve()
def show(path):
    return subprocess.check_output(['git','show',path]).decode()
def module(code):
    return 'data:text/javascript;base64,'+base64.b64encode(code.encode()).decode()

with TemporaryDirectory(dir=Path.cwd()) as temp,sync_playwright() as pw:
    root=Path(temp)
    subprocess.run(['git','archive',r2,'apps/editor/src','packages/core/src','packages/brush-rt/src','-o',str(root/'old.tar')],check=True)
    subprocess.run(['tar','-xf','old.tar'],cwd=root,check=True)
    (root/'bundle.mjs').write_text(show(audit+'remaining/build-old-reference.mjs'))
    subprocess.run(['node','bundle.mjs',temp],cwd=root,check=True)
    server=ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=site))
    Thread(target=server.serve_forever,daemon=True).start()
    browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'))
    page=browser.new_page()
    page.goto('http://127.0.0.1:%d/release.json'%server.server_port)
    page.add_script_tag(path=str(root/'audit-results/old-reference.js'))
    worker=next((site/'assets').glob('raster.worker-*.js')).name
    page.evaluate("""url=>{
      const w=new Worker(url,{type:'module'});
      window.runFX=(_,source,mask,width,height,step,alphaLocked=false)=>new Promise((resolve,reject)=>{
        w.onmessage=({data})=>data.error?reject(Error(data.error)):resolve(data.pixels);
        w.onerror=e=>reject(Error(e.message));
        w.postMessage({source,mask,width,height,steps:[step],alphaLocked});
      });
    }""",'/assets/'+worker)
    effects=show(audit+'remaining/effect-differential.py').split('evaluate(r"""')[1].split('""")')[0]
    rows=page.evaluate(effects.replace('w,h,lockStep);','w,h,lockStep,true);'))
    counts={field:sum(r[field] for r in rows) for field in ['cases','pass','rejected','diff']}
    counts['alphaLockEqual']=sum(r['alphaLockDifferent'] is False for r in rows)
    print(json.dumps(counts))
    assert len(rows)==36 and counts['alphaLockEqual']==36 and counts['cases']==527 and not counts['diff']
    compare=show(audit+'closing/compare.py').split('evaluate("""')[1].split('""",module')[0]
    start=compare.index('          render(')
    end=compare.index('delta=Math.max',start)
    compare=compare[:start]+"""          const out=new Uint8ClampedArray(read(back));
          current.blendArtworkPixel(out,0,s,s[3]/255*opacity/100,{mode,space:'srgb'},0,0);
          const """+compare[end:]
    path='packages/brush-rt/src/layer-blending.mjs'
    modes=page.evaluate(compare.replace('async module=>{','async ([module,next])=>{const current=await import(next);'),
                        [module(show(r2+':'+path)),module(Path(path).read_text())])
    print(json.dumps(modes))
    assert len(modes)==5 and all(v['exact']==108 for v in modes.values())
    browser.close()
    server.shutdown()
