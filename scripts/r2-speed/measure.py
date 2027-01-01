"""Run on a loopback static server containing the two built preview folders.
Use fresh isolated contexts only. No application test hook or QA backend.
python measure.py http://127.0.0.1:PORT/illustro/r2-ui-overhaul/ 3 > before.jsonl
"""
import os, sys, json, traceback
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

url=sys.argv[1]
assert urlparse(url).hostname in ('localhost','127.0.0.1') and url.endswith('/')
init="""
window.showSaveFilePicker=async()=> (await navigator.storage.getDirectory()).getFileHandle('bench.illustro',{create:true});
window.q=s=>document.querySelector(s);
window.t=()=>Math.round(performance.now());
window.frame=()=>new Promise(resolve=>requestAnimationFrame(()=>resolve(t())));
window.until=async f=>{const d=t()+60000;while(!f()){if(t()>d)throw Error(String(f)+' '+q('#status')?.textContent);await frame()}return t()};
window.measure=async(selector,ready)=>{
 const s=t();q(selector).click();const reaction=await frame()-s;
 const shown=await until(ready)-s;return [reaction,shown,await frame()-s]
};
window.showWorks=async n=>{
 const s=t(); q('#ihNavWorks').click();
 const r={response:await frame()-s};
 r.screen=await until(()=>!!q('#ihWorkGrid').getClientRects().length)-s;
 r.first=await until(()=>q('.ih-work-preview')&&!q('.ih-work-preview').disabled)-s;
 const images=until(()=>q('.ih-work-preview img')?.naturalWidth).then(v=>v-s);
 r.cards=await until(()=>q('#ihWorksLoading').hidden&&q('#ihWorkGrid').childElementCount===n)-s;
 r.image=await images;
 r.visible=await until(()=>[...document.querySelectorAll('.ih-work-preview')].slice(0,3).every(b=>b.querySelector('img')?.naturalWidth))-s;
 return r
};
"""
# Clone metadata + genuine thumbnail for list rendering only. Only the original has a real journal.
seed="""async n=>{
 const name=(await indexedDB.databases()).find(d=>d.name.endsWith('work-library-v1')).name;
 const db=await new Promise(ok=>{const r=indexedDB.open(name);r.onsuccess=()=>ok(r.result)});
 const base=await new Promise(ok=>{const r=db.transaction('works').objectStore('works').getAll();r.onsuccess=()=>ok(r.result[0])});
 const c=document.createElement('canvas'); c.width=180;c.height=120;
 const blob=base.thumbnail||await new Promise(ok=>c.toBlob(ok));
 await new Promise((ok,fail)=>{
 const tx=db.transaction('works','readwrite');
 for(let i=1;i<n;i++)tx.objectStore('works').put({...base,documentId:crypto.randomUUID(),name:'制作 '+i,updatedAt:base.updatedAt+i*10000,thumbnail:blob,thumbnailRevision:base.revisionId});
 tx.oncomplete=ok;tx.onabort=()=>fail(tx.error)
 });db.close();return [base.documentId,base.width,base.height,blob.size]
}"""
def run(browser,w,h,extra,n):
    ctx=browser.new_context(viewport={'width':1400,'height':900},locale='ja-JP')
    try:
        p=ctx.new_page();p.set_default_timeout(65000)
        errors=[];p.on('pageerror',lambda e:errors.append(str(e)))
        ev=p.evaluate
        p.add_init_script(init)
        p.goto(url+'?perf=1',wait_until='domcontentloaded')
        m={'size':[w,h],'extraLayers':extra,'works':n,'browser':browser.version}
        m['home']=ev("until(()=>q('#ihStart')?.offsetWidth)")
        m['newDialog']=ev("measure('#ihStart',()=>q('#ihNewDialog').open)")
        ev("""([w,h])=>{for(const [k,v] of [['Width',w],['Height',h]]){const el=q('#ihNew'+k);el.value=v}
         q('#ihNewHeight').dispatchEvent(new Event('input',{bubbles:true}))}""",[w,h])
        p.wait_for_timeout(600)
        m['create']=ev("""async()=>{
         const start=t();q('#ihNewCreate').click();const r={response:await frame()-start};
         r.screen=await until(()=>q('#ihApp').hidden&&q('#canvas').offsetWidth)-start;
         r.ready=await until(()=>!q('#app').inert&&!q('#save').disabled&&performance.getEntriesByName('illustro-canvas:click-to-editable').length)-start;
         r.nextFrame=await frame()-start;
         r.stages=Object.fromEntries(performance.getEntriesByType('measure').filter(x=>x.name.startsWith('illustro-canvas:')).map(x=>[x.name.slice(16),Math.round(x.duration)]));return r
        }""")
        print('created',m,file=sys.stderr,flush=True)
        p.wait_for_timeout(400)
        m['panel']=ev("measure('#fileActionsOpen',()=>q('#exportImage').offsetWidth)")
        p.keyboard.press('Escape')
        m['autosave']=ev("""async count=>{let times=[];
        for(let i=0;i<count;i++){
         const el=q('#saveState'),old=el.dataset.protectedThrough;await until(()=>!q('#addLayer').disabled);
         const start=t();q('#addLayer').click();
         times.push(await until(()=>old!==el.dataset.protectedThrough&&el.dataset.autosavePending==='false')-start)
        }return times}""",extra)
        p.mouse.move(440,360);p.mouse.down();p.mouse.move(512,398,steps=6);p.mouse.up()
        p.wait_for_timeout(600)
        m['save']=ev("""async()=>{
         const s=t();q('#save').click();const response=await frame()-s;
         const done=await until(()=>q('#status').textContent.includes('確認済み')&&q('#saveState').dataset.saving==='false')-s;
         const file=await (await (await navigator.storage.getDirectory()).getFileHandle('bench.illustro')).getFile();
         return {response,done,bytes:file.size,revision:q('#saveState').dataset.protectedThrough}
        }""")
        print('saved',m['save'],file=sys.stderr,flush=True)
        if not ev("q('#exportImage').offsetWidth"):ev("q('#fileActionsOpen').click()")
        ev("q('#exportImage').click()")
        export=p.locator('dialog[open]').get_by_role('button',name='書き出す',exact=True)
        with p.expect_download() as d: export.evaluate('e=>{window.exportTime=t();e.click()}')
        m['exportBytes']=d.value.path().stat().st_size
        m['export']=ev("t()-exportTime")
        p.keyboard.press('Escape')
        ev("measure('#home',()=>!q('#ihApp').hidden)")
        p.wait_for_timeout(600)
        m['seed']=ev(seed,n)
        assert m['seed'][1:3]==[w,h]
        m['gallery']=ev("showWorks",n)
        ev("measure('#ihNavHome',()=>!!q('#ihStart').offsetWidth)")
        m['repeat']=ev("showWorks",n)
        print('gallery',m['gallery'],m['repeat'],file=sys.stderr,flush=True)
        p.reload(wait_until='domcontentloaded')
        m['reload']=ev("until(()=>q('#ihNavWorks')?.offsetWidth)")
        m['reloadList']=ev("showWorks",n)
        m['open']=ev("""id=>measure('[data-work-id="'+id+'"] .ih-work-preview',()=>q('#ihApp').hidden&&!q('#save').disabled)""",m['seed'][0])
        m['errors']=errors
        print(json.dumps(m,ensure_ascii=False),flush=True)
    finally:
        ctx.close()
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=['--enable-unsafe-swiftshader','--disable-dev-shm-usage'])
    for i in range(int(sys.argv[2])):
        for size in [(512,384,0,36),(2048,1536,7,300)]:
            try:run(browser,*size)
            except Exception:
                traceback.print_exc()
                if os.getenv('STOP'):raise
    browser.close()
